package migrations

import (
	"context"

	"go.laravel.com/schema"
)

func createEntriesTable(ctx context.Context) error {
	return schema.Create(ctx, "entries", func(table *schema.Blueprint) {
		table.ID()
		table.ForeignID("user_id").Constrained().CascadeOnDelete()
		table.ForeignID("contact_id").Constrained().CascadeOnDelete()
		table.String("type").Length(4)
		table.BigInteger("amount_paise")
		table.Date("entry_date")
		table.Date("due_date").Nullable()
		table.String("note").Nullable()
		table.Timestamps()

		table.Check("entries_type_check", "type in ('gave', 'got')")
		table.Check("entries_amount_check", "amount_paise > 0")
		table.Index("contact_id", "entry_date")
		table.Index("user_id", "entry_date")
	})
}
