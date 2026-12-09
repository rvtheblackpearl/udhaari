package actions

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"time"

	"go.laravel.com/date"
	"go.laravel.com/model"

	"app/models"
)

const tokenLifetime = 90 * 24 * time.Hour

// IssueToken creates an API token for the user and returns the plain text, which is never stored...
func IssueToken(ctx context.Context, user *models.User, name string) (string, error) {
	plain := rand.Text() + rand.Text()
	expires := date.Now(ctx).Add(tokenLifetime)

	token := models.APIToken{
		UserID:    user.ID,
		TokenHash: HashToken(plain),
		Name:      name,
		ExpiresAt: &expires,
	}
	if err := model.Create(ctx, &token); err != nil {
		return "", err
	}

	return plain, nil
}

func HashToken(plain string) string {
	sum := sha256.Sum256([]byte(plain))

	return hex.EncodeToString(sum[:])
}
