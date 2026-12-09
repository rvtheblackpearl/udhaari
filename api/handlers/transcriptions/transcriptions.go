package transcriptions

import (
	"errors"
	"log/slog"
	"net/http"
	"strconv"

	"go.laravel.com/rate"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"

	"app/models"
	"app/services"
	"app/support/stt"
)

// MaxAudioKB matches Whisper's 25 MB upload cap; a 2-minute voice note is usually under 1 MB...
const MaxAudioKB = 25 * 1024

type TranscriptionForm struct {
	Audio *web.Upload `json:"audio"`
}

func (f *TranscriptionForm) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Audio, rule.Required, rule.File,
			rule.Mimes("audio/*", "video/webm", "video/mp4", "application/ogg").Message("Please upload an audio recording."),
			rule.Max(MaxAudioKB)),
	)
}

// Store turns a voice note into text. The audio is only forwarded to the provider, never stored...
func Store(r *web.Request) *web.Response {
	form, err := r.Validate[TranscriptionForm]()
	if err != nil {
		return web.Fail(err)
	}
	user := r.User[models.User]()

	limit := rate.PerMinute(10)
	key := "transcribe:" + strconv.FormatInt(user.ID, 10)
	if _, err := rate.Check(r, key, limit); err != nil {
		if tooMany, ok := errors.AsType[*rate.TooManyAttemptsError](err); ok {
			return web.Fail(tooMany.On("audio", "Too many recordings in a minute. Please wait a bit."))
		}
		return web.Fail(err)
	}
	if err := rate.Hit(r, key, limit); err != nil {
		return web.Fail(err)
	}

	result, err := services.From(r).STT.Transcribe(r, form.Audio.Attachment())
	if errors.Is(err, stt.ErrNotConfigured) {
		return web.JSON(map[string]string{"message": "Voice input isn't set up yet: add a speech-to-text provider key on the server."}).
			WithStatus(http.StatusServiceUnavailable)
	}
	if err != nil {
		slog.ErrorContext(r, "Transcription failed.", "error", err)
		return web.JSON(map[string]string{"message": "Couldn't understand the recording right now. Please try again."}).
			WithStatus(http.StatusBadGateway)
	}

	return web.JSON(map[string]any{"data": map[string]string{"text": result.Text, "provider": result.Provider}})
}
