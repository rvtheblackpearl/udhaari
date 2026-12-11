package mails

import "go.laravel.com/mail"

// GroupInvite tells someone they were added to a group.
type GroupInvite struct {
	InviterName string
	GroupName   string
	Name        string
	URL         string
	// HasAccount: they already use Udhaari, so the group is waiting for them.
	HasAccount bool
}

func (m GroupInvite) Build() mail.Message {
	return mail.Message{
		Subject: m.InviterName + " added you to " + m.GroupName + " on Udhaari",
		View:    "mails.group-invite",
		Data:    m,
	}
}
