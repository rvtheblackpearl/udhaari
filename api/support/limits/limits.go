// Package limits holds Udhaari's abuse limits: how often people can sign up, guess
// passwords and use the paid-for AI features, and how much data one account can hold.
package limits

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"

	"go.laravel.com/rate"
	"go.laravel.com/web"

	"app/models"
)

const (
	// MaxContacts and MaxEntries cap one account, far above real personal use.
	MaxContacts = 2_000
	MaxEntries  = 50_000
)

// envInt reads a positive whole number from the environment, or returns def.
func envInt(name string, def int) int {
	if n, err := strconv.Atoi(strings.TrimSpace(os.Getenv(name))); err == nil && n > 0 {
		return n
	}
	return def
}

// tooMany turns a rate-limit refusal into a field error with message; other errors
// (such as a cache failure) are returned as they are.
func tooMany(err error, field, message string) error {
	if t, ok := errors.AsType[*rate.TooManyAttemptsError](err); ok {
		return t.On(field, message)
	}
	return err
}

// Signup allows 5 new accounts an hour (20 a day) from one IP address.
func Signup(r *web.Request) error {
	_, err := rate.Attempt(r, "signup:"+r.IP(), rate.PerHour(5), rate.PerDay(20))
	return tooMany(err, "email", "Too many sign-ups from your network. Please try again later.")
}

// Login guards password guessing three ways: one email from one IP (5/min), one email
// from anywhere (10 per 15 min), and one IP across all emails (30/min).
type Login struct {
	pair, email, ip string
}

var (
	loginPair  = rate.PerMinute(5)
	loginEmail = rate.Per(10, 15*time.Minute)
	loginIP    = rate.PerMinute(30)
)

func NewLogin(r *web.Request, email string) Login {
	email = strings.ToLower(email)
	return Login{pair: "login:" + email + "|" + r.IP(), email: "login-email:" + email, ip: "login-ip:" + r.IP()}
}

// Check refuses the attempt if any of the three limits is used up. It records nothing.
func (l Login) Check(r *web.Request) error {
	for _, c := range []struct {
		key   string
		limit rate.Limit
	}{{l.pair, loginPair}, {l.email, loginEmail}, {l.ip, loginIP}} {
		if _, err := rate.Check(r, c.key, c.limit); err != nil {
			return tooMany(err, "email", "Too many login attempts. Please try again in :seconds seconds.")
		}
	}
	return nil
}

// Failed records a wrong password against all three limits.
func (l Login) Failed(r *web.Request) error {
	if err := rate.Hit(r, l.pair, loginPair); err != nil {
		return err
	}
	if err := rate.Hit(r, l.email, loginEmail); err != nil {
		return err
	}
	return rate.Hit(r, l.ip, loginIP)
}

// Succeeded clears this email's counters (the IP counter keeps running).
func (l Login) Succeeded(r *web.Request) {
	_ = rate.Clear(r, l.pair)
	_ = rate.Clear(r, l.email)
}

// PasswordCheck limits wrong "current password" answers to 5 an hour per user,
// so a stolen token can't be used to guess the password.
type PasswordCheck struct{ key string }

var passwordLimit = rate.PerHour(5)

func NewPasswordCheck(user *models.User) PasswordCheck {
	return PasswordCheck{key: "current-password:" + strconv.FormatInt(user.ID, 10)}
}

func (p PasswordCheck) Check(r *web.Request) error {
	_, err := rate.Check(r, p.key, passwordLimit)
	return tooMany(err, "current_password", "Too many wrong passwords. Please try again later.")
}

func (p PasswordCheck) Failed(r *web.Request) error { return rate.Hit(r, p.key, passwordLimit) }
func (p PasswordCheck) Succeeded(r *web.Request)    { _ = rate.Clear(r, p.key) }

// AI limits one AI feature ("import" or "voice") to 10 a minute and AI_DAILY_PER_USER
// (default 50) a day per user, plus AI_DAILY_TOTAL (default 2000) a day for everyone
// together, so no one can use up the provider's free quota for all users.
func AI(r *web.Request, feature, field string, user *models.User) error {
	perUser := envInt("AI_DAILY_PER_USER", 50)
	total := envInt("AI_DAILY_TOTAL", 2000)

	_, err := rate.Attempt(r, "ai-"+feature+":"+strconv.FormatInt(user.ID, 10), rate.PerMinute(10), rate.PerDay(perUser))
	if t, ok := errors.AsType[*rate.TooManyAttemptsError](err); ok {
		if t.RetryAfter > 2*time.Minute {
			return t.On(field, fmt.Sprintf("You've reached today's limit of %d. It refills gradually over the day.", perUser))
		}
		return t.On(field, "Too many in a minute. Please wait :seconds seconds.")
	}
	if err != nil {
		return err
	}

	_, err = rate.Attempt(r, "ai-"+feature+":all", rate.PerDay(total))
	return tooMany(err, field, "This feature is very busy today. Please try again later.")
}

// CanAddContacts reports an error if adding n people would pass MaxContacts.
func CanAddContacts(ctx context.Context, user *models.User, n int) error {
	count, err := models.ContactsOf(user).Count(ctx)
	if err != nil {
		return err
	}
	if count+n > MaxContacts {
		return fmt.Errorf("%w: you can have up to %d people", ErrTooMuchData, MaxContacts)
	}
	return nil
}

// CanAddEntries reports an error if adding n entries would pass MaxEntries.
func CanAddEntries(ctx context.Context, user *models.User, n int) error {
	count, err := models.EntriesOf(user).Count(ctx)
	if err != nil {
		return err
	}
	if count+n > MaxEntries {
		return fmt.Errorf("%w: you can have up to %d entries", ErrTooMuchData, MaxEntries)
	}
	return nil
}

// ErrTooMuchData marks an account that has reached MaxContacts or MaxEntries.
var ErrTooMuchData = errors.New("account limit reached")

// Allow records one attempt for key against every limit, returning a field error with
// message once any of them is used up. Give each limit a different time span.
func Allow(r *web.Request, key, field, message string, limit rate.Limit, more ...rate.Limit) error {
	_, err := rate.Attempt(r, key, limit, more...)
	return tooMany(err, field, message)
}
