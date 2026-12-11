package models

import "time"

// Purposes of an EmailCode.
const (
	CodeVerify = "verify"
	CodeReset  = "reset"
)

type EmailCode struct {
	ID        int64     `json:"id"`
	UserID    int64     `json:"-"`
	Purpose   string    `json:"purpose"`
	CodeHash  string    `json:"-"`
	Attempts  int       `json:"-"`
	ExpiresAt time.Time `json:"expires_at"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

func (EmailCode) TableName() string {
	return "email_codes"
}
