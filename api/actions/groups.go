package actions

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"log/slog"
	"slices"
	"strings"

	"go.laravel.com/config"
	"go.laravel.com/date"
	"go.laravel.com/db"
	"go.laravel.com/mail"
	"go.laravel.com/model"

	"app/mails"
	"app/models"
)

// MaxGroupMembers keeps groups to a sensible size.
const MaxGroupMembers = 50

// ErrNotMember means the user isn't in the group; handlers answer 404 so groups stay private.
var ErrNotMember = errors.New("not a member of this group")

// Membership loads a group and the signed-in user's member row in it.
func Membership(ctx context.Context, user *models.User, groupID int64) (models.Group, models.GroupMember, error) {
	me, err := model.Query[models.GroupMember]().WhereEq("group_id", groupID).WhereEq("user_id", user.ID).First(ctx)
	if db.IsNotFound(err) {
		return models.Group{}, models.GroupMember{}, ErrNotMember
	}
	if err != nil {
		return models.Group{}, models.GroupMember{}, err
	}
	group, err := model.Find[models.Group](ctx, groupID)
	return group, me, err
}

// ClaimInvites links invites sent to the user's (confirmed) email to their account.
func ClaimInvites(ctx context.Context, user *models.User) error {
	if !user.Verified() {
		return nil
	}
	_, err := model.Query[models.GroupMember]().
		WhereEq("email", strings.ToLower(user.Email)).
		WhereNull("user_id").
		Update(ctx, db.Values{"user_id": user.ID})
	return err
}

// MembersOf lists a group's members, oldest first.
func MembersOf(ctx context.Context, groupID int64) ([]models.GroupMember, error) {
	return model.Query[models.GroupMember]().WhereEq("group_id", groupID).OrderBy("id").Get(ctx)
}

// Invite adds someone to a group by email and emails them. If the email already has a
// confirmed account, they are linked straight away.
func Invite(ctx context.Context, inviter *models.User, group models.Group, email, name string) (models.GroupMember, error) {
	email = strings.ToLower(strings.TrimSpace(email))
	member := models.GroupMember{GroupID: group.ID, Email: email, Name: strings.TrimSpace(name), Role: models.RoleMember}
	existing, err := model.Query[models.User]().WhereEq("email", email).First(ctx)
	if err != nil && !db.IsNotFound(err) {
		return member, err
	}
	if err == nil && existing.Verified() {
		member.UserID = &existing.ID
		if member.Name == "" {
			member.Name = existing.Name
		}
	}
	if member.Name == "" {
		member.Name = strings.Split(email, "@")[0]
	}
	if err := model.Create(ctx, &member); err != nil {
		return member, err
	}

	invite := mails.GroupInvite{
		InviterName: inviter.Name,
		GroupName:   group.Name,
		Name:        member.Name,
		URL:         appURL(ctx) + "/groups/" + fmt.Sprint(group.ID),
		HasAccount:  member.UserID != nil,
	}
	if err := mail.To(mail.Address{Name: member.Name, Email: email}).Send(ctx, invite); err != nil {
		// The member is added either way; a failed email shouldn't undo that.
		slog.ErrorContext(ctx, "Sending a group invite failed.", "error", err)
	}
	return member, nil
}

// Log records one line of group history.
func Log(ctx context.Context, user *models.User, groupID int64, kind string, subjectID *int64, summary string) error {
	var uid *int64
	if user != nil {
		uid = &user.ID
	}
	return model.Create(ctx, &models.GroupActivity{GroupID: groupID, UserID: uid, Kind: kind, SubjectID: subjectID, Summary: summary})
}

// SplitInput is one member's part of an expense as typed in the form.
type SplitInput struct {
	MemberID int64 `json:"member_id"`
	// Value means: equal → 1 to include, 0 to leave out; exact → paise; percent → basis
	// points (12.5% = 1250); shares → whole share units.
	Value int64 `json:"value"`
}

// PayerInput is how much one member paid towards an expense.
type PayerInput struct {
	MemberID  int64 `json:"member_id"`
	PaidPaise int64 `json:"paid_paise"`
}

// SplitError is a problem with how an expense is split, shown to the person.
type SplitError struct{ Message string }

func (e *SplitError) Error() string { return e.Message }

// BuildSplits checks payers and shares and works out what everyone paid and owes. The
// owed amounts always add up to the total exactly; leftover paise go one by one to the
// first people in the list.
func BuildSplits(splitType string, amount int64, payers []PayerInput, shares []SplitInput, members []models.GroupMember) ([]models.GroupSplit, error) {
	inGroup := make(map[int64]bool, len(members))
	for _, m := range members {
		inGroup[m.ID] = true
	}

	paid := map[int64]int64{}
	var paidTotal int64
	for _, p := range payers {
		if !inGroup[p.MemberID] {
			return nil, &SplitError{"Someone who paid isn't in this group."}
		}
		if p.PaidPaise < 0 {
			return nil, &SplitError{"Paid amounts can't be negative."}
		}
		paid[p.MemberID] += p.PaidPaise
		paidTotal += p.PaidPaise
	}
	if paidTotal != amount {
		return nil, &SplitError{fmt.Sprintf("What people paid adds up to %s, but the expense is %s.", FormatPaise(paidTotal), FormatPaise(amount))}
	}

	type part struct {
		member int64
		value  int64
	}
	var parts []part
	seen := map[int64]bool{}
	for _, s := range shares {
		if !inGroup[s.MemberID] {
			return nil, &SplitError{"Someone in the split isn't in this group."}
		}
		if seen[s.MemberID] {
			return nil, &SplitError{"Someone is in the split twice."}
		}
		seen[s.MemberID] = true
		if s.Value < 0 {
			return nil, &SplitError{"Shares can't be negative."}
		}
		if s.Value > 0 {
			parts = append(parts, part{s.MemberID, s.Value})
		}
	}
	if len(parts) == 0 {
		return nil, &SplitError{"Pick at least one person to split with."}
	}

	owed := map[int64]int64{}
	switch splitType {
	case models.SplitEqual:
		for i := range parts {
			parts[i].value = 1
		}
		spread(amount, parts, func(p part) int64 { return p.value }, owed, func(p part) int64 { return p.member })
	case models.SplitExact:
		var sum int64
		for _, p := range parts {
			sum += p.value
			owed[p.member] = p.value
		}
		if sum != amount {
			return nil, &SplitError{fmt.Sprintf("The amounts add up to %s, but the expense is %s.", FormatPaise(sum), FormatPaise(amount))}
		}
	case models.SplitPercent:
		var sum int64
		for _, p := range parts {
			sum += p.value
		}
		if sum != 10_000 {
			return nil, &SplitError{fmt.Sprintf("The percentages add up to %s%%, not 100%%.", trimZeros(float64(sum)/100))}
		}
		spread(amount, parts, func(p part) int64 { return p.value }, owed, func(p part) int64 { return p.member })
	case models.SplitShares:
		spread(amount, parts, func(p part) int64 { return p.value }, owed, func(p part) int64 { return p.member })
	default:
		return nil, &SplitError{"Unknown split type."}
	}

	var splits []models.GroupSplit
	for _, m := range members {
		value := int64(0)
		for _, p := range parts {
			if p.member == m.ID {
				value = p.value
			}
		}
		if paid[m.ID] == 0 && owed[m.ID] == 0 && value == 0 {
			continue
		}
		splits = append(splits, models.GroupSplit{MemberID: m.ID, PaidPaise: paid[m.ID], OwedPaise: owed[m.ID], ShareValue: value})
	}
	return splits, nil
}

// spread divides amount in proportion to weight(p), giving leftover paise to the first
// parts so the results add up exactly.
func spread[P any](amount int64, parts []P, weight func(P) int64, out map[int64]int64, key func(P) int64) {
	var total int64
	for _, p := range parts {
		total += weight(p)
	}
	var given int64
	for _, p := range parts {
		share := amount * weight(p) / total
		out[key(p)] += share
		given += share
	}
	for i := 0; given < amount; i = (i + 1) % len(parts) {
		out[key(parts[i])]++
		given++
	}
}

func trimZeros(f float64) string {
	return strings.TrimRight(strings.TrimRight(fmt.Sprintf("%.2f", f), "0"), ".")
}

// Debt is "From owes To Amount".
type Debt struct {
	FromMemberID int64 `json:"from_member_id"`
	ToMemberID   int64 `json:"to_member_id"`
	AmountPaise  int64 `json:"amount_paise"`
}

// GroupBalances is everyone's position in a group.
type GroupBalances struct {
	// Net per member: positive means the group owes them, negative means they owe.
	Net   map[int64]int64
	Debts []Debt
	// TotalSpent is the sum of all (not deleted) expenses.
	TotalSpent int64
	// Owed per member: their share of all expenses.
	Owed map[int64]int64
}

// Balances works out who owes whom in a group. With simplify on, debts are reduced to
// the fewest payments; otherwise each pair of people keeps its own running total.
func Balances(ctx context.Context, group models.Group) (GroupBalances, error) {
	b := GroupBalances{Net: map[int64]int64{}, Owed: map[int64]int64{}}

	expenses, err := model.Query[models.GroupExpense]().WhereEq("group_id", group.ID).WhereNull("deleted_at").Get(ctx)
	if err != nil {
		return b, err
	}
	ids := make([]int64, len(expenses))
	for i, e := range expenses {
		ids[i] = e.ID
		b.TotalSpent += e.AmountPaise
	}
	var splits []models.GroupSplit
	if len(ids) > 0 {
		if splits, err = model.Query[models.GroupSplit]().WhereIn("expense_id", ids).Get(ctx); err != nil {
			return b, err
		}
	}
	settlements, err := model.Query[models.GroupSettlement]().WhereEq("group_id", group.ID).WhereNull("deleted_at").Get(ctx)
	if err != nil {
		return b, err
	}

	byExpense := map[int64][]models.GroupSplit{}
	for _, s := range splits {
		byExpense[s.ExpenseID] = append(byExpense[s.ExpenseID], s)
		b.Net[s.MemberID] += s.PaidPaise - s.OwedPaise
		b.Owed[s.MemberID] += s.OwedPaise
	}
	for _, s := range settlements {
		b.Net[s.FromMemberID] += s.AmountPaise
		b.Net[s.ToMemberID] -= s.AmountPaise
	}

	if group.SimplifyDebts {
		b.Debts = simplify(b.Net)
		return b, nil
	}

	// Pairwise: each person's share of an expense is owed to the payers, in proportion
	// to what each paid.
	owes := map[[2]int64]int64{}
	for _, e := range expenses {
		parts := byExpense[e.ID]
		for _, debtor := range parts {
			if debtor.OwedPaise == 0 {
				continue
			}
			var given int64
			payers := slices.DeleteFunc(slices.Clone(parts), func(p models.GroupSplit) bool { return p.PaidPaise == 0 })
			for i, payer := range payers {
				share := debtor.OwedPaise * payer.PaidPaise / e.AmountPaise
				if i == len(payers)-1 {
					share = debtor.OwedPaise - given
				}
				given += share
				if payer.MemberID != debtor.MemberID {
					owes[[2]int64{debtor.MemberID, payer.MemberID}] += share
				}
			}
		}
	}
	for _, s := range settlements {
		owes[[2]int64{s.FromMemberID, s.ToMemberID}] -= s.AmountPaise
	}
	done := map[[2]int64]bool{}
	for pair := range owes {
		a, c := pair[0], pair[1]
		key := [2]int64{min(a, c), max(a, c)}
		if done[key] {
			continue
		}
		done[key] = true
		n := owes[[2]int64{a, c}] - owes[[2]int64{c, a}]
		switch {
		case n > 0:
			b.Debts = append(b.Debts, Debt{a, c, n})
		case n < 0:
			b.Debts = append(b.Debts, Debt{c, a, -n})
		}
	}
	slices.SortFunc(b.Debts, func(x, y Debt) int { return cmp.Compare(y.AmountPaise, x.AmountPaise) })
	return b, nil
}

// simplify settles everyone with the fewest payments: the biggest debtor pays the
// biggest creditor, repeatedly.
func simplify(net map[int64]int64) []Debt {
	type person struct {
		id     int64
		amount int64
	}
	var creditors, debtors []person
	for id, n := range net {
		switch {
		case n > 0:
			creditors = append(creditors, person{id, n})
		case n < 0:
			debtors = append(debtors, person{id, -n})
		}
	}
	order := func(a, b person) int { return cmp.Or(cmp.Compare(b.amount, a.amount), cmp.Compare(a.id, b.id)) }
	slices.SortFunc(creditors, order)
	slices.SortFunc(debtors, order)

	var debts []Debt
	for i, j := 0, 0; i < len(debtors) && j < len(creditors); {
		pay := min(debtors[i].amount, creditors[j].amount)
		debts = append(debts, Debt{debtors[i].id, creditors[j].id, pay})
		debtors[i].amount -= pay
		creditors[j].amount -= pay
		if debtors[i].amount == 0 {
			i++
		}
		if creditors[j].amount == 0 {
			j++
		}
	}
	return debts
}

// SplitsOf loads the splits of the given expenses, grouped by expense.
func SplitsOf(ctx context.Context, expenses []models.GroupExpense) error {
	if len(expenses) == 0 {
		return nil
	}
	ids := make([]int64, len(expenses))
	for i, e := range expenses {
		ids[i] = e.ID
	}
	splits, err := model.Query[models.GroupSplit]().WhereIn("expense_id", ids).OrderBy("id").Get(ctx)
	if err != nil {
		return err
	}
	by := map[int64][]models.GroupSplit{}
	for _, s := range splits {
		by[s.ExpenseID] = append(by[s.ExpenseID], s)
	}
	for i := range expenses {
		expenses[i].Splits = by[expenses[i].ID]
		if expenses[i].Splits == nil {
			expenses[i].Splits = []models.GroupSplit{}
		}
	}
	return nil
}

// SaveSplits replaces an expense's splits.
func SaveSplits(ctx context.Context, expenseID int64, splits []models.GroupSplit) error {
	if _, err := model.Query[models.GroupSplit]().WhereEq("expense_id", expenseID).Delete(ctx); err != nil {
		return err
	}
	for i := range splits {
		splits[i].ExpenseID = expenseID
		if err := model.Create(ctx, &splits[i]); err != nil {
			return err
		}
	}
	return nil
}

// Today is a small helper for handlers that default dates.
func Today(ctx context.Context) date.Date { return date.Today(ctx) }

func appURL(ctx context.Context) string { return strings.TrimRight(config.From(ctx).App.URL, "/") }
