package actions

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"strings"
	"time"

	"go.laravel.com/date"
	"go.laravel.com/model"

	"app/models"
)

const (
	tokenLifetime = 90 * 24 * time.Hour
	// maxTokens is how many signed-in devices one account keeps; the oldest are signed out.
	maxTokens = 20
)

// IssueToken creates an API token for the user and returns the plain text, which is never stored.
// It also removes the user's expired tokens and, past maxTokens, the oldest ones.
func IssueToken(ctx context.Context, user *models.User, name string) (string, error) {
	if err := pruneTokens(ctx, user); err != nil {
		return "", err
	}

	plain := rand.Text() + rand.Text()
	expires := date.Now(ctx).Add(tokenLifetime)

	token := models.APIToken{
		UserID:    user.ID,
		TokenHash: HashToken(plain),
		Name:      DeviceName(name),
		ExpiresAt: &expires,
	}
	if err := model.Create(ctx, &token); err != nil {
		return "", err
	}

	return plain, nil
}

func pruneTokens(ctx context.Context, user *models.User) error {
	mine := func() *model.Builder[models.APIToken] {
		return model.Query[models.APIToken]().WhereEq("user_id", user.ID)
	}
	if _, err := mine().WhereLt("expires_at", date.Now(ctx)).Delete(ctx); err != nil {
		return err
	}

	// Keep room for the new token: the newest maxTokens-1 stay.
	old, err := mine().OrderByDesc("id").Offset(maxTokens - 1).Get(ctx)
	if err != nil || len(old) == 0 {
		return err
	}
	ids := make([]int64, len(old))
	for i, t := range old {
		ids[i] = t.ID
	}
	_, err = mine().WhereIn("id", ids).Delete(ctx)
	return err
}

// DeviceName cleans the name a client sends for its token ("Web", "iPhone"...).
func DeviceName(name string) string {
	name = strings.TrimSpace(strings.Map(func(r rune) rune {
		if r < 32 || r == 127 {
			return -1
		}
		return r
	}, name))
	if name == "" {
		return "web"
	}
	if len([]rune(name)) > 50 {
		name = string([]rune(name)[:50])
	}
	return name
}

func HashToken(plain string) string {
	sum := sha256.Sum256([]byte(plain))

	return hex.EncodeToString(sum[:])
}
