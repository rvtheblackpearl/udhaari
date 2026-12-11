// Package mails holds Udhaari's emails.
package mails

import (
	"go.laravel.com/mail"

	"app/models"
)

// Code emails a 6-digit code that confirms an address or resets a password.
type Code struct {
	Name    string
	Code    string
	Purpose string
	Minutes int
}

func (m Code) Build() mail.Message {
	subject := "Your Udhaari confirmation code: " + m.Code
	if m.Purpose == models.CodeReset {
		subject = "Your Udhaari password reset code: " + m.Code
	}

	return mail.Message{Subject: subject, View: "mails.code", Data: m}
}
