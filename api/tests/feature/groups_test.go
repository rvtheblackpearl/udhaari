package feature_test

import (
	"strconv"
	"testing"

	"go.laravel.com/laraveltest"
	"go.laravel.com/mail"
	"go.laravel.com/mailtest"

	"app/database/factories"
	"app/mails"
	"app/models"
	"app/tests"
)

type groupDetail struct {
	Data struct {
		ID         int64 `json:"id"`
		MyMemberID int64 `json:"my_member_id"`
		MyNetPaise int64 `json:"my_net_paise"`
		Members    []struct {
			ID       int64  `json:"id"`
			Email    string `json:"email"`
			Joined   bool   `json:"joined"`
			NetPaise int64  `json:"net_paise"`
		} `json:"members"`
		Debts []struct {
			From   int64 `json:"from_member_id"`
			To     int64 `json:"to_member_id"`
			Amount int64 `json:"amount_paise"`
		} `json:"debts"`
	} `json:"data"`
}

func (g groupDetail) member(t *testing.T, email string) int64 {
	t.Helper()
	for _, m := range g.Data.Members {
		if m.Email == email {
			return m.ID
		}
	}
	t.Fatalf("%s isn't in the group", email)
	return 0
}

// newGroup makes a group owned by the acting user with the given people invited.
func newGroup(t *testing.T, me *laraveltest.Client, emails ...string) groupDetail {
	t.Helper()
	members := []map[string]string{}
	for _, e := range emails {
		members = append(members, map[string]string{"email": e})
	}
	return me.PostJSON("/api/v1/groups", map[string]any{"name": "Manali trip", "members": members}).
		AssertCreated().JSON[groupDetail]()
}

func expense(amount int64, splitType string, payers, splits []map[string]int64) map[string]any {
	return map[string]any{
		"description": "Dinner", "amount_paise": amount, "expense_date": "2026-12-01",
		"split_type": splitType, "payers": payers, "splits": splits,
	}
}

func paid(member, paise int64) map[string]int64 {
	return map[string]int64{"member_id": member, "paid_paise": paise}
}

func part(member, value int64) map[string]int64 {
	return map[string]int64{"member_id": member, "value": value}
}

func TestInvitedPeopleGetAnEmailAndSeeTheGroupOnceTheyJoin(t *testing.T) {
	client := tests.New(t)
	emails := mailtest.New(client)
	owner := client.Create(factories.User)
	me := client.ActingAs(&owner)

	g := newGroup(t, me, "Priya@Example.com")
	emails.AssertSent(func(m mails.GroupInvite, email *mail.Email) bool {
		return m.GroupName == "Manali trip" && !m.HasAccount && email.HasTo("priya@example.com")
	})
	if g.Data.Members[1].Joined {
		t.Fatal("Priya hasn't signed up yet, so she shouldn't be joined")
	}

	priya := client.WithToken(register(t, client, "priya@example.com"))
	priya.GetJSON("/api/v1/groups").AssertStatus(403) // email not confirmed yet
	priya.PostJSON("/api/v1/auth/email/verify", map[string]any{"code": lastCode(t, emails, models.CodeVerify)}).AssertOK()
	priya.GetJSON("/api/v1/groups").AssertOK().AssertJSONCount("data", 1).AssertJSONPath("data.0.name", "Manali trip")
	priya.GetJSON("/api/v1/groups/" + itoa(g.Data.ID)).AssertOK().AssertJSONPath("data.members.1.joined", true)
}

func TestPeopleOutsideAGroupCantSeeIt(t *testing.T) {
	client := tests.New(t)
	mailtest.New(client)
	owner := client.Create(factories.User)
	stranger := client.Create(factories.User)
	g := newGroup(t, client.ActingAs(&owner), "a@example.com")

	other := client.ActingAs(&stranger)
	other.GetJSON("/api/v1/groups/" + itoa(g.Data.ID)).AssertStatus(404)
	other.GetJSON("/api/v1/groups/" + itoa(g.Data.ID) + "/expenses").AssertStatus(404)
	other.PostJSON("/api/v1/groups/"+itoa(g.Data.ID)+"/members", map[string]any{"email": "x@example.com"}).AssertStatus(404)
	other.GetJSON("/api/v1/groups").AssertJSONCount("data", 0)
}

func TestEqualSplitsAddUpToThePaisa(t *testing.T) {
	client := tests.New(t)
	mailtest.New(client)
	owner := client.Create(factories.User)
	me := client.ActingAs(&owner)
	g := newGroup(t, me, "a@example.com", "b@example.com")
	url := "/api/v1/groups/" + itoa(g.Data.ID)
	mine, a, b := g.Data.MyMemberID, g.member(t, "a@example.com"), g.member(t, "b@example.com")

	// ₹100 three ways: 33.34 + 33.33 + 33.33.
	me.PostJSON(url+"/expenses", expense(10_000, "equal", []map[string]int64{paid(mine, 10_000)},
		[]map[string]int64{part(mine, 1), part(a, 1), part(b, 1)})).
		AssertCreated().
		AssertJSONPath("data.splits.0.owed_paise", 3334).
		AssertJSONPath("data.splits.1.owed_paise", 3333).
		AssertJSONPath("data.splits.2.owed_paise", 3333)

	me.GetJSON(url).AssertOK().
		AssertJSONPath("data.my_net_paise", 6666).
		AssertJSONPath("data.total_spent_paise", 10_000).
		AssertJSONCount("data.debts", 2)
}

func TestSplitsMustAddUp(t *testing.T) {
	client := tests.New(t)
	mailtest.New(client)
	owner := client.Create(factories.User)
	me := client.ActingAs(&owner)
	g := newGroup(t, me, "a@example.com")
	url := "/api/v1/groups/" + itoa(g.Data.ID) + "/expenses"
	mine, a := g.Data.MyMemberID, g.member(t, "a@example.com")

	me.PostJSON(url, expense(10_000, "percent", []map[string]int64{paid(mine, 10_000)},
		[]map[string]int64{part(mine, 6000), part(a, 3000)})).AssertStatus(422)
	me.PostJSON(url, expense(10_000, "exact", []map[string]int64{paid(mine, 10_000)},
		[]map[string]int64{part(mine, 6000), part(a, 3000)})).AssertStatus(422)
	me.PostJSON(url, expense(10_000, "equal", []map[string]int64{paid(mine, 9_000)},
		[]map[string]int64{part(mine, 1), part(a, 1)})).AssertStatus(422)
	me.PostJSON(url, expense(10_000, "equal", []map[string]int64{paid(mine, 10_000)},
		[]map[string]int64{part(999_999, 1)})).AssertStatus(422)

	// 60/40 by percent and 2:1 by shares both work.
	me.PostJSON(url, expense(10_000, "percent", []map[string]int64{paid(mine, 10_000)},
		[]map[string]int64{part(mine, 6000), part(a, 4000)})).AssertCreated().AssertJSONPath("data.splits.1.owed_paise", 4000)
	me.PostJSON(url, expense(9_000, "shares", []map[string]int64{paid(a, 9_000)},
		[]map[string]int64{part(mine, 2), part(a, 1)})).AssertCreated().AssertJSONPath("data.splits.0.owed_paise", 6000)
}

func TestSimplifyingDebtsCutsOutTheMiddlePerson(t *testing.T) {
	client := tests.New(t)
	mailtest.New(client)
	owner := client.Create(factories.User)
	me := client.ActingAs(&owner)
	g := newGroup(t, me, "b@example.com", "c@example.com")
	url := "/api/v1/groups/" + itoa(g.Data.ID)
	a, b, c := g.Data.MyMemberID, g.member(t, "b@example.com"), g.member(t, "c@example.com")

	// A paid ₹100 for B; B paid ₹100 for C.
	me.PostJSON(url+"/expenses", expense(10_000, "exact", []map[string]int64{paid(a, 10_000)}, []map[string]int64{part(b, 10_000)})).AssertCreated()
	me.PostJSON(url+"/expenses", expense(10_000, "exact", []map[string]int64{paid(b, 10_000)}, []map[string]int64{part(c, 10_000)})).AssertCreated()

	// Simplified (the default): C pays A directly.
	simple := me.GetJSON(url).AssertOK().JSON[groupDetail]()
	if len(simple.Data.Debts) != 1 || simple.Data.Debts[0].From != c || simple.Data.Debts[0].To != a || simple.Data.Debts[0].Amount != 10_000 {
		t.Fatalf("simplified debts = %+v, want C owes A ₹100", simple.Data.Debts)
	}

	me.PutJSON(url, map[string]any{"name": "Manali trip", "simplify_debts": false}).AssertOK().AssertJSONCount("data.debts", 2)
}

func TestSettlingUpClearsTheBalance(t *testing.T) {
	client := tests.New(t)
	mailtest.New(client)
	owner := client.Create(factories.User)
	me := client.ActingAs(&owner)
	g := newGroup(t, me, "b@example.com")
	url := "/api/v1/groups/" + itoa(g.Data.ID)
	a, b := g.Data.MyMemberID, g.member(t, "b@example.com")

	me.PostJSON(url+"/expenses", expense(5_000, "equal", []map[string]int64{paid(a, 5_000)}, []map[string]int64{part(a, 1), part(b, 1)})).AssertCreated()
	me.DeleteJSON(url + "/members/" + itoa(b)).AssertStatus(422) // still owes ₹25

	me.PostJSON(url+"/settlements", map[string]any{"from_member_id": a, "to_member_id": a, "amount_paise": 2_500, "settled_on": "2026-12-02"}).AssertStatus(422)
	me.PostJSON(url+"/settlements", map[string]any{"from_member_id": b, "to_member_id": a, "amount_paise": 2_500, "settled_on": "2026-12-02"}).AssertCreated()
	me.GetJSON(url).AssertOK().AssertJSONPath("data.my_net_paise", 0).AssertJSONCount("data.debts", 0)
}

func TestDeletedExpensesCanBeRestored(t *testing.T) {
	client := tests.New(t)
	mailtest.New(client)
	owner := client.Create(factories.User)
	me := client.ActingAs(&owner)
	g := newGroup(t, me, "b@example.com")
	url := "/api/v1/groups/" + itoa(g.Data.ID)
	a, b := g.Data.MyMemberID, g.member(t, "b@example.com")

	id := me.PostJSON(url+"/expenses", expense(5_000, "equal", []map[string]int64{paid(a, 5_000)}, []map[string]int64{part(a, 1), part(b, 1)})).
		AssertCreated().JSON[created]().Data.ID
	me.DeleteJSON(url + "/expenses/" + itoa(id)).AssertNoContent()
	me.GetJSON(url).AssertJSONPath("data.my_net_paise", 0)
	me.GetJSON(url + "/expenses").AssertJSONCount("data.expenses", 0)
	me.GetJSON(url+"/activity").AssertOK().AssertJSONPath("data.0.kind", "expense_deleted").AssertJSONPath("data.0.can_undo", true)

	me.PostJSON(url+"/expenses/"+itoa(id)+"/restore", nil).AssertOK()
	me.GetJSON(url).AssertJSONPath("data.my_net_paise", 2_500)
	me.PostJSON(url+"/expenses/"+itoa(id)+"/restore", nil).AssertStatus(404)
}

func TestOnlyTheOwnerCanDeleteAGroup(t *testing.T) {
	client := tests.New(t)
	emails := mailtest.New(client)
	owner := client.Create(factories.User)
	g := newGroup(t, client.ActingAs(&owner), "b@example.com")

	b := client.WithToken(register(t, client, "b@example.com"))
	b.PostJSON("/api/v1/auth/email/verify", map[string]any{"code": lastCode(t, emails, models.CodeVerify)}).AssertOK()
	b.DeleteJSON("/api/v1/groups/" + itoa(g.Data.ID)).AssertStatus(403)
	client.ActingAs(&owner).DeleteJSON("/api/v1/groups/" + itoa(g.Data.ID)).AssertNoContent()
	b.GetJSON("/api/v1/groups").AssertJSONCount("data", 0)
}

func TestUPIIDOnProfile(t *testing.T) {
	client := tests.New(t)
	user := client.Create(factories.User)
	me := client.ActingAs(&user)

	me.PutJSON("/api/v1/auth/me", map[string]any{"name": user.Name, "email": user.Email, "upi_id": "not a upi"}).AssertStatus(422)
	me.PutJSON("/api/v1/auth/me", map[string]any{"name": user.Name, "email": user.Email, "upi_id": "Ranjan@okhdfcbank"}).
		AssertOK().AssertJSONPath("data.upi_id", "ranjan@okhdfcbank")
	me.PutJSON("/api/v1/auth/me", map[string]any{"name": user.Name, "email": user.Email}).AssertOK().AssertJSONPath("data.upi_id", "ranjan@okhdfcbank")
	me.PutJSON("/api/v1/auth/me", map[string]any{"name": user.Name, "email": user.Email, "upi_id": ""}).AssertOK().AssertJSONPath("data.upi_id", nil)
}

func itoa(n int64) string { return strconv.FormatInt(n, 10) }
