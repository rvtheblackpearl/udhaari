// Package stt turns recorded audio into text with a speech-to-text provider picked in .env.
//
//	STT_PROVIDER=groq           # groq | openai
//	STT_FALLBACK=               # optional, comma-separated: tried in order if the primary fails
//	STT_MODEL=                  # optional: overrides the primary provider's model
//	STT_LANGUAGE=               # optional ISO code (e.g. hi, en); empty lets the model detect it
//	GROQ_API_KEY / OPENAI_API_KEY are shared with the LLM settings.
//
// Both providers speak OpenAI's /audio/transcriptions format, so one code path serves them.
package stt

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"strings"
	"time"

	"go.laravel.com/config"
	"go.laravel.com/httpclient"
)

var ErrNotConfigured = errors.New("stt: no provider is configured; set STT_PROVIDER and that provider's API key")

// Hint helps the model spell names and money words the way people write them in a ledger...
const hint = "Notes about money given to and taken from friends, in English, Hindi or Hinglish. " +
	"Example: Gave Rahul 1500 for petrol. Amit se 2000 liye. Priya ne 500 wapas kiye."

type Provider struct {
	Name    string
	BaseURL string
	Model   string
	APIKey  string
}

type Result struct {
	Text     string
	Provider string
}

type Client struct {
	providers []Provider
	language  string
	timeout   time.Duration
}

type preset struct {
	baseURL string
	model   string
	keyEnv  string
}

var presets = map[string]preset{
	"groq":   {baseURL: "https://api.groq.com/openai/v1", model: "whisper-large-v3-turbo", keyEnv: "GROQ_API_KEY"},
	"openai": {baseURL: "https://api.openai.com/v1", model: "whisper-1", keyEnv: "OPENAI_API_KEY"},
}

func New(env *config.Env) *Client {
	names := []string{strings.ToLower(strings.TrimSpace(env.String("STT_PROVIDER", "groq")))}
	for _, name := range env.List("STT_FALLBACK") {
		if name = strings.ToLower(strings.TrimSpace(name)); name != "" && name != names[0] {
			names = append(names, name)
		}
	}

	client := &Client{
		language: strings.TrimSpace(env.String("STT_LANGUAGE", "")),
		timeout:  time.Duration(env.Int("STT_TIMEOUT", 60)) * time.Second,
	}
	for i, name := range names {
		p, ok := presets[name]
		if !ok {
			continue
		}

		provider := Provider{Name: name, BaseURL: p.baseURL, Model: p.model, APIKey: env.String(p.keyEnv, "")}
		if i == 0 {
			provider.Model = env.String("STT_MODEL", provider.Model)
		}
		if provider.APIKey == "" {
			continue
		}

		client.providers = append(client.providers, provider)
	}

	return client
}

func (c *Client) Providers() []Provider {
	return c.providers
}

// Transcribe sends the audio to each provider in turn until one returns text...
func (c *Client) Transcribe(ctx context.Context, audio httpclient.Attachment) (Result, error) {
	if len(c.providers) == 0 {
		return Result{}, ErrNotConfigured
	}

	var errs []error
	for _, p := range c.providers {
		text, err := c.transcribe(ctx, p, audio)
		if err == nil {
			return Result{Text: text, Provider: p.Name}, nil
		}
		errs = append(errs, fmt.Errorf("%s: %w", p.Name, err))
		if ctx.Err() != nil {
			break
		}
	}

	return Result{}, errors.Join(errs...)
}

type transcription struct {
	Text string `json:"text"`
}

func (c *Client) transcribe(ctx context.Context, p Provider, audio httpclient.Attachment) (string, error) {
	fields := url.Values{
		"model":           {p.Model},
		"response_format": {"json"},
		"temperature":     {"0"},
		"prompt":          {hint},
	}
	if c.language != "" {
		fields.Set("language", c.language)
	}

	res, err := httpclient.Timeout(c.timeout).
		AcceptJSON().
		Token(p.APIKey).
		Attach("file", audio).
		Form(fields).
		Post(ctx, strings.TrimRight(p.BaseURL, "/")+"/audio/transcriptions")
	if err != nil {
		return "", err
	}
	if res.Failed() {
		body := res.Text()
		if len(body) > 300 {
			body = body[:300] + "…"
		}
		return "", fmt.Errorf("HTTP %d: %s", res.Status, body)
	}

	out, err := res.JSON[transcription]()
	if err != nil {
		return "", err
	}

	return strings.TrimSpace(out.Text), nil
}
