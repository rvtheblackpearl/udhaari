package importpreviews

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
)

type PreviewForm struct {
	Text string `json:"text"`
}

func (f *PreviewForm) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Text, rule.Required, rule.Max(actions.MaxImportText)).Label("text"),
	)
}

// Store sends the pasted text to the LLM and returns rows to review. Nothing is saved here...
func Store(r *web.Request) *web.Response {
	form, err := r.Validate[PreviewForm]()
	if err != nil {
		return web.Fail(err)
	}
	user := r.User[models.User]()

	if err := limits.AI(r, "import", "text", user); err != nil {
		return web.Fail(err)
	}

	preview, err := actions.PreviewImport(r, user, form.Text)
	if errors.Is(err, llm.ErrNotConfigured) {
		return web.JSON(map[string]string{"message": "Smart import isn't set up yet: add an LLM provider key on the server."}).
			WithStatus(http.StatusServiceUnavailable)
	}
	if err != nil {
		slog.ErrorContext(r, "Import preview failed.", "error", err)
		return web.JSON(map[string]string{"message": "Couldn't read your notes right now. Please try again in a moment."}).
			WithStatus(http.StatusBadGateway)
	}

	return web.JSON(map[string]any{"data": preview})
}
