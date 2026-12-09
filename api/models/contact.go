package models

import (
	"time"

	"go.laravel.com/date"
	"go.laravel.com/model"
)

type Contact struct {
	ID        int64     `json:"id"`
	UserID    int64     `json:"-"`
	Name      string    `json:"name"`
	Phone     *string   `json:"phone"`
	Note      *string   `json:"note"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`

	// Positive: the contact owes the user. Negative: the user owes the contact...
	BalancePaise int64      `json:"balance_paise" db:"-"`
	LastEntryOn  *date.Date `json:"last_entry_at" db:"-"`
}

// ContactsOf scopes contacts to their owner, so another user's contact is a 404...
func ContactsOf(user *User) *model.Builder[Contact] {
	return model.Query[Contact]().WhereEq("user_id", user.ID)
}
