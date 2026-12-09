// Package llm talks to a chat model from one of several providers, picked in .env.
//
//	LLM_PROVIDER=groq            # groq | gemini | openrouter | openai | anthropic | ollama
//	LLM_FALLBACK=gemini          # optional, comma-separated: tried in order if the primary fails
//	LLM_MODEL=                   # optional: overrides the primary provider's model
//	LLM_BASE_URL=                # optional: overrides the primary provider's URL
//	GROQ_API_KEY=... GEMINI_API_KEY=... (one key per provider; <NAME>_MODEL overrides its model)
//
// Every provider except Anthropic speaks the OpenAI chat-completions format, so one code
// path serves them; Anthropic gets its own small adapter.
package llm

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"go.laravel.com/config"
	"go.laravel.com/httpclient"
)

var ErrNotConfigured = errors.New("llm: no provider is configured; set LLM_PROVIDER and that provider's API key")

type Provider struct {
	Name    string
	BaseURL string
	Model   string
	APIKey  string
}

// Result is the model's reply plus which provider answered, for logs and the UI.
type Result struct {
	Text     string
	Provider string
	Model    string
}

type Client struct {
	providers []Provider
	timeout   time.Duration
}

type preset struct {
	baseURL string
	model   string
	keyEnv  string
	keyless bool
}

// Defaults for each provider. Models change often: override with LLM_MODEL or <NAME>_MODEL...
var presets = map[string]preset{
	"groq":       {baseURL: "https://api.groq.com/openai/v1", model: "openai/gpt-oss-120b", keyEnv: "GROQ_API_KEY"},
	"gemini":     {baseURL: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-flash-latest", keyEnv: "GEMINI_API_KEY"},
	"openrouter": {baseURL: "https://openrouter.ai/api/v1", model: "openai/gpt-oss-120b", keyEnv: "OPENROUTER_API_KEY"},
	"openai":     {baseURL: "https://api.openai.com/v1", model: "gpt-5-mini", keyEnv: "OPENAI_API_KEY"},
	"anthropic":  {baseURL: "https://api.anthropic.com/v1", model: "claude-haiku-5-5", keyEnv: "ANTHROPIC_API_KEY"},
	"ollama":     {baseURL: "http://host.docker.internal:11434/v1", model: "gemma4:12b", keyless: true},
}

// New reads the provider chain from the environment. Providers without a key are skipped,
// so a fallback you haven't set up yet does no harm...
func New(env *config.Env) *Client {
	names := []string{strings.ToLower(strings.TrimSpace(env.String("LLM_PROVIDER", "groq")))}
	for _, name := range env.List("LLM_FALLBACK") {
		if name = strings.ToLower(strings.TrimSpace(name)); name != "" && name != names[0] {
			names = append(names, name)
		}
	}

	client := &Client{timeout: time.Duration(env.Int("LLM_TIMEOUT", 45)) * time.Second}
	for i, name := range names {
		p, ok := presets[name]
		if !ok {
			continue
		}

		provider := Provider{
			Name:    name,
			BaseURL: p.baseURL,
			Model:   env.String(strings.ToUpper(name)+"_MODEL", p.model),
		}
		if p.keyEnv != "" {
			provider.APIKey = env.String(p.keyEnv, "")
		}
		if i == 0 {
			provider.Model = env.String("LLM_MODEL", provider.Model)
			provider.BaseURL = env.String("LLM_BASE_URL", provider.BaseURL)
		}
		if provider.APIKey == "" && !p.keyless {
			continue
		}

		client.providers = append(client.providers, provider)
	}

	return client
}

// Providers lists the configured chain, primary first...
func (c *Client) Providers() []Provider {
	return c.providers
}

// JSON asks the model for a JSON object, trying each provider in turn until one answers...
func (c *Client) JSON(ctx context.Context, system, user string) (Result, error) {
	if len(c.providers) == 0 {
		return Result{}, ErrNotConfigured
	}

	var errs []error
	for _, p := range c.providers {
		text, err := c.ask(ctx, p, system, user)
		if err == nil {
			return Result{Text: text, Provider: p.Name, Model: p.Model}, nil
		}
		errs = append(errs, fmt.Errorf("%s: %w", p.Name, err))
		if ctx.Err() != nil {
			break
		}
	}

	return Result{}, errors.Join(errs...)
}

func (c *Client) ask(ctx context.Context, p Provider, system, user string) (string, error) {
	if p.Name == "anthropic" {
		return c.askAnthropic(ctx, p, system, user)
	}

	return c.askOpenAI(ctx, p, system, user)
}

type openAIReply struct {
	Choices []struct {
		Message struct {
			Content string `json:"content"`
		} `json:"message"`
	} `json:"choices"`
}

func (c *Client) askOpenAI(ctx context.Context, p Provider, system, user string) (string, error) {
	req := httpclient.Timeout(c.timeout).AcceptJSON()
	if p.APIKey != "" {
		req = req.Token(p.APIKey)
	}

	res, err := req.JSON(map[string]any{
		"model":       p.Model,
		"temperature": 0,
		"messages": []map[string]string{
			{"role": "system", "content": system},
			{"role": "user", "content": user},
		},
		"response_format": map[string]string{"type": "json_object"},
	}).Post(ctx, strings.TrimRight(p.BaseURL, "/")+"/chat/completions")
	if err != nil {
		return "", err
	}
	if res.Failed() {
		return "", statusError(res)
	}

	reply, err := res.JSON[openAIReply]()
	if err != nil {
		return "", err
	}
	if len(reply.Choices) == 0 || strings.TrimSpace(reply.Choices[0].Message.Content) == "" {
		return "", errors.New("empty reply")
	}

	return reply.Choices[0].Message.Content, nil
}

type anthropicReply struct {
	Content []struct {
		Type string `json:"type"`
		Text string `json:"text"`
	} `json:"content"`
}

func (c *Client) askAnthropic(ctx context.Context, p Provider, system, user string) (string, error) {
	res, err := httpclient.Timeout(c.timeout).
		AcceptJSON().
		Header("x-api-key", p.APIKey).
		Header("anthropic-version", "2023-06-01").
		JSON(map[string]any{
			"model":       p.Model,
			"max_tokens":  4096,
			"temperature": 0,
			"system":      system + "\nReply with the JSON object only.",
			"messages":    []map[string]string{{"role": "user", "content": user}},
		}).
		Post(ctx, strings.TrimRight(p.BaseURL, "/")+"/messages")
	if err != nil {
		return "", err
	}
	if res.Failed() {
		return "", statusError(res)
	}

	reply, err := res.JSON[anthropicReply]()
	if err != nil {
		return "", err
	}
	for _, block := range reply.Content {
		if block.Type == "text" && strings.TrimSpace(block.Text) != "" {
			return block.Text, nil
		}
	}

	return "", errors.New("empty reply")
}

func statusError(res *httpclient.Response) error {
	body := res.Text()
	if len(body) > 300 {
		body = body[:300] + "…"
	}

	return fmt.Errorf("HTTP %d: %s", res.Status, body)
}
