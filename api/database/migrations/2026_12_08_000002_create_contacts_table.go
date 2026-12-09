package migrations

import (
	"context"

	"go.laravel.com/schema"
)

func createContactsTable(ctx context.Context) error {
	return schema.Create(ctx, "contacts", func(table *schema.Blueprint) {
		table.ID()
		table.ForeignID("user_id").Constrained().CascadeOnDelete()
		table.String("name").Length(100)
		table.String("phone").Length(20).Nullable()
		table.String("note").Nullable()
		table.Timestamps()

		table.Index("user_id", "name")
	})
}
