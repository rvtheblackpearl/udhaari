package migrations

import (
	"context"

	"go.laravel.com/schema"
)

func createAPITokensTable(ctx context.Context) error {
	return schema.Create(ctx, "api_tokens", func(table *schema.Blueprint) {
		table.ID()
		table.ForeignID("user_id").Constrained().CascadeOnDelete()
		table.Char("token_hash").Length(64).Unique()
		table.String("name").Length(50)
		table.Timestamp("last_used_at").Nullable()
		table.Timestamp("expires_at").Nullable()
		table.Timestamps()
	})
}
