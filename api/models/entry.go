package models

import (
	"time"

	"go.laravel.com/date"
	"go.laravel.com/model"
)

type EntryType string

const (
	Gave EntryType = "gave"
	Got  EntryType = "got"
)

type Entry struct {
	ID          int64      `json:"id"`
	UserID      int64      `json:"-"`
	ContactID   int64      `json:"contact_id"`
	Type        EntryType  `json:"type"`
	AmountPaise int64      `json:"amount_paise"`
	EntryDate   date.Date  `json:"entry_date"`
	DueDate     *date.Date `json:"due_date"`
	Note        *string    `json:"note"`
	CreatedAt   time.Time  `json:"created_at"`
	UpdatedAt   time.Time  `json:"updated_at"`

	ContactName string `json:"contact_name,omitzero" db:"-"`
}

// Signed is the entry's effect on the contact's balance: giving money raises what they owe you...
func (e Entry) Signed() int64 {
	if e.Type == Got {
		return -e.AmountPaise
	}

	return e.AmountPaise
}

func EntriesOf(user *User) *model.Builder[Entry] {
	return model.Query[Entry]().WhereEq("user_id", user.ID)
}
