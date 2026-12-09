package apitokens

import (
	"time"

	"go.laravel.com/auth"
	"go.laravel.com/date"
	"go.laravel.com/db"
	"go.laravel.com/model"
	"go.laravel.com/web"

	"app/actions"
	"app/models"
)

// User is the request guard for the API: it finds the user behind an `Authorization: Bearer` token...
func User(r *web.Request) (*models.User, error) {
	plain := r.BearerToken()
	if plain == "" {
		return nil, nil
	}

	token, err := Current(r)
	if db.IsNotFound(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}

	now := date.Now(r)
	if token.ExpiresAt != nil && !token.ExpiresAt.After(now) {
		return nil, nil
	}

	if token.LastUsedAt == nil || now.Sub(*token.LastUsedAt) > 5*time.Minute {
		if err := model.Update(r, &token, db.Values{"last_used_at": now}); err != nil {
			return nil, err
		}
	}

	user, err := model.Find[models.User](r, token.UserID)

	return auth.Found(&user, err)
}

// Current returns the token row the request was sent with...
func Current(r *web.Request) (models.APIToken, error) {
	return model.Query[models.APIToken]().
		WhereEq("token_hash", actions.HashToken(r.BearerToken())).
		First(r)
}
