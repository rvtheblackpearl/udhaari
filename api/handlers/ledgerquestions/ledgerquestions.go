// Package ledgerquestions answers "Ask your ledger" questions.
package ledgerquestions

import (
	"errors"
	"log/slog"
	"net/http"

	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"

	"app/actions"
	"app/models"
	"app/support/limits"
	"app/support/llm"
	"app/support/rules"
)

type QuestionForm struct {
	Question string `json:"question"`
}

func (f *QuestionForm) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Question, rule.Required, rules.NotBlank, rules.PlainText, rule.Max(actions.MaxQuestion)).Label("question"),
	)
}

// Store answers a question. Only the question text goes to the AI provider; the
// numbers come from the user's own ledger, computed here.
func Store(r *web.Request) *web.Response {
	form, err := r.Validate[QuestionForm]()
	if err != nil {
		return web.Fail(err)
	}
	user := r.User[models.User]()

	if err := limits.AI(r, "ask", "question", user); err != nil {
		return web.Fail(err)
	}

	answer, err := actions.Ask(r, user, form.Question)
	if errors.Is(err, llm.ErrNotConfigured) {
		return web.JSON(map[string]string{"message": "Ask your ledger isn't set up yet: add an LLM provider key on the server."}).
			WithStatus(http.StatusServiceUnavailable)
	}
	if err != nil {
		slog.ErrorContext(r, "Ask your ledger failed.", "error", err)
		return web.JSON(map[string]string{"message": "Couldn't answer that right now. Please try again in a moment."}).
			WithStatus(http.StatusBadGateway)
	}

	return web.JSON(map[string]any{"data": answer})
}
