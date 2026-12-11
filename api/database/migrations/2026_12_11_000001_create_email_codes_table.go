package migrations

import (
	"context"

	"go.laravel.com/schema"
)

// email_codes holds the 6-digit codes we email to confirm an address or reset a password.
// Only a hash of each code is stored.
func createEmailCodesTable(ctx context.Context) error {
	return schema.Create(ctx, "email_codes", func(table *schema.Blueprint) {
		table.ID()
		table.ForeignID("user_id").Constrained().CascadeOnDelete()
		table.String("purpose").Length(16)
		table.Char("code_hash").Length(64)
		table.SmallInteger("attempts").Default(0)
		table.Timestamp("expires_at")
		table.Timestamps()

		table.Check("email_codes_purpose_check", "purpose in ('verify', 'reset')")
		table.Index("user_id", "purpose")
	})
}
