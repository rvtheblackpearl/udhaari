package migrations

import (
	"context"

	"go.laravel.com/schema"
)

// Shared groups (Splitwise-style). Members are identified by email; user_id is set once
// that person has a confirmed Udhaari account. Amounts are integer paise.
func createGroupTables(ctx context.Context) error {
	if err := schema.Alter(ctx, "users", func(table *schema.Blueprint) {
		table.String("upi_id").Length(64).Nullable()
	}); err != nil {
		return err
	}

	if err := schema.Create(ctx, "groups", func(table *schema.Blueprint) {
		table.ID()
		table.String("name").Length(60)
		table.String("emoji").Length(16).Nullable()
		table.Boolean("simplify_debts").Default(true)
		table.ForeignID("created_by").Nullable().References("users").NullOnDelete()
		table.Timestamps()
	}); err != nil {
		return err
	}

	if err := schema.Create(ctx, "group_members", func(table *schema.Blueprint) {
		table.ID()
		table.ForeignID("group_id").Constrained().CascadeOnDelete()
		table.ForeignID("user_id").Nullable().Constrained().NullOnDelete()
		table.String("email")
		table.String("name").Length(100)
		table.String("role").Length(10).Default("member")
		table.Timestamps()

		table.Check("group_members_role_check", "role in ('owner', 'member')")
		table.Unique("group_id", "email")
		table.Index("email")
		table.Index("user_id")
	}); err != nil {
		return err
	}

	if err := schema.Create(ctx, "group_expenses", func(table *schema.Blueprint) {
		table.ID()
		table.ForeignID("group_id").Constrained().CascadeOnDelete()
		table.String("description").Length(100)
		table.BigInteger("amount_paise")
		table.Date("expense_date")
		table.String("note").Nullable()
		table.String("split_type").Length(10)
		table.ForeignID("created_by").Nullable().References("users").NullOnDelete()
		table.ForeignID("updated_by").Nullable().References("users").NullOnDelete()
		table.Timestamps()
		table.SoftDeletes()

		table.Check("group_expenses_amount_check", "amount_paise > 0")
		table.Check("group_expenses_split_check", "split_type in ('equal', 'exact', 'percent', 'shares')")
		table.Index("group_id", "expense_date")
	}); err != nil {
		return err
	}

	if err := schema.Create(ctx, "group_expense_splits", func(table *schema.Blueprint) {
		table.ID()
		table.ForeignID("expense_id").References("group_expenses").CascadeOnDelete()
		table.ForeignID("member_id").References("group_members").CascadeOnDelete()
		table.BigInteger("paid_paise").Default(0)
		table.BigInteger("owed_paise").Default(0)
		// What the person typed for their share (paise, basis points or share units), so
		// the edit form can show it again.
		table.BigInteger("share_value").Default(0)
		table.Timestamps()

		table.Check("group_expense_splits_amounts_check", "paid_paise >= 0 and owed_paise >= 0")
		table.Unique("expense_id", "member_id")
	}); err != nil {
		return err
	}

	if err := schema.Create(ctx, "group_settlements", func(table *schema.Blueprint) {
		table.ID()
		table.ForeignID("group_id").Constrained().CascadeOnDelete()
		table.ForeignID("from_member_id").References("group_members").CascadeOnDelete()
		table.ForeignID("to_member_id").References("group_members").CascadeOnDelete()
		table.BigInteger("amount_paise")
		table.Date("settled_on")
		table.String("note").Nullable()
		table.ForeignID("created_by").Nullable().References("users").NullOnDelete()
		table.Timestamps()
		table.SoftDeletes()

		table.Check("group_settlements_amount_check", "amount_paise > 0")
		table.Check("group_settlements_people_check", "from_member_id <> to_member_id")
		table.Index("group_id")
	}); err != nil {
		return err
	}

	return schema.Create(ctx, "group_activities", func(table *schema.Blueprint) {
		table.ID()
		table.ForeignID("group_id").Constrained().CascadeOnDelete()
		table.ForeignID("user_id").Nullable().Constrained().NullOnDelete()
		table.String("kind").Length(32)
		table.BigInteger("subject_id").Nullable()
		table.String("summary")
		table.Timestamps()

		table.Index("group_id", "created_at")
	})
}
