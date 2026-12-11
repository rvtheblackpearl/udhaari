package actions

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"fmt"
	"math/big"
	"strconv"
	"time"

	"go.laravel.com/date"
	"go.laravel.com/db"
	"go.laravel.com/mail"
	"go.laravel.com/model"

	"app/mails"
	"app/models"
)

const (
	codeLifetime = 15 * time.Minute
	// maxCodeAttempts wrong guesses burn a code; with 6 digits that leaves a 1 in 200,000 chance.
	maxCodeAttempts = 5
)

func codesOf(user *models.User, purpose string) *model.Builder[models.EmailCode] {
	return model.Query[models.EmailCode]().WhereEq("user_id", user.ID).WhereEq("purpose", purpose)
}

func hashCode(user *models.User, purpose, code string) string {
	sum := sha256.Sum256([]byte(strconv.FormatInt(user.ID, 10) + ":" + purpose + ":" + code))
	return hex.EncodeToString(sum[:])
}

// SendCode replaces the user's code for purpose with a fresh 6-digit one and emails it.
func SendCode(ctx context.Context, user *models.User, purpose string) error {
	n, err := rand.Int(rand.Reader, big.NewInt(1_000_000))
	if err != nil {
		return err
	}
	code := fmt.Sprintf("%06d", n.Int64())

	if _, err := codesOf(user, purpose).Delete(ctx); err != nil {
		return err
	}
	row := models.EmailCode{
		UserID:    user.ID,
		Purpose:   purpose,
		CodeHash:  hashCode(user, purpose, code),
		ExpiresAt: date.Now(ctx).Add(codeLifetime),
	}
	if err := model.Create(ctx, &row); err != nil {
		return err
	}

	return mail.To(user).Send(ctx, mails.Code{
		Name: user.Name, Code: code, Purpose: purpose, Minutes: int(codeLifetime / time.Minute),
	})
}

// HasActiveCode reports whether the user already has an unexpired, unburned code for purpose.
func HasActiveCode(ctx context.Context, user *models.User, purpose string) (bool, error) {
	return codesOf(user, purpose).WhereGt("expires_at", date.Now(ctx)).WhereLt("attempts", maxCodeAttempts).Exists(ctx)
}

// UseCode reports whether code is the user's current code for purpose. A right code is
// used up; a wrong one counts as an attempt, and maxCodeAttempts wrong ones burn the code.
func UseCode(ctx context.Context, user *models.User, purpose, code string) (bool, error) {
	row, err := codesOf(user, purpose).WhereGt("expires_at", date.Now(ctx)).OrderByDesc("id").First(ctx)
	if db.IsNotFound(err) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if row.Attempts >= maxCodeAttempts {
		return false, nil
	}

	if subtle.ConstantTimeCompare([]byte(row.CodeHash), []byte(hashCode(user, purpose, code))) != 1 {
		return false, model.Update(ctx, &row, db.Values{"attempts": row.Attempts + 1})
	}

	_, err = codesOf(user, purpose).Delete(ctx)
	return err == nil, err
}
