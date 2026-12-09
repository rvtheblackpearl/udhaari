package services

import (
	"context"

	laravel "go.laravel.com"
	"go.laravel.com/config"

	"app/support/llm"
	"app/support/stt"
)

type Services struct {
	LLM *llm.Client
	STT *stt.Client
}

func New(env *config.Env, app *laravel.App) Services {
	return Services{
		LLM: llm.New(env),
		STT: stt.New(env),
	}
}

func From(ctx context.Context) *Services {
	return laravel.ServicesOf[*Services](ctx)
}
