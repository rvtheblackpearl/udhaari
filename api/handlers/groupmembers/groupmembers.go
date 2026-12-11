// Package groupmembers adds people to a group by email and removes them.
package groupmembers

import (
	"fmt"
	"net/http"

	"go.laravel.com/db"
	"go.laravel.com/model"
	"go.laravel.com/web"

	"app/actions"
	"app/handlers/groups"
	"app/models"
	"app/support/rules"
)

func Store(r *web.Request) *web.Response {
	group, me, err := groups.Load(r)
	if err != nil {
		return groups.Fail(err)
	}
	form, err := r.Validate[groups.MemberInput]()
	if err != nil {
		return web.Fail(err)
	}
	user := r.User[models.User]()

	count, err := model.Query[models.GroupMember]().WhereEq("group_id", group.ID).Count(r)
	if err != nil {
		return web.Fail(err)
	}
	if count >= actions.MaxGroupMembers {
		return web.Invalid("email", fmt.Sprintf("A group can have up to %d people.", actions.MaxGroupMembers))
	}
	taken, err := model.Query[models.GroupMember]().WhereEq("group_id", group.ID).WhereEq("email", form.Email).Exists(r)
	if err != nil {
		return web.Fail(err)
	}
	if taken {
		return web.Invalid("email", "This person is already in the group.")
	}

	member, err := actions.Invite(r, user, group, form.Email, rules.Clean(form.Name))
	if err != nil {
		return web.Fail(err)
	}
	_ = actions.Log(r, user, group.ID, "member_added", &member.ID, fmt.Sprintf("%s added %s", me.Name, member.Name))

	detail, err := groups.Detail(r, user, group.ID)
	if err != nil {
		return web.Fail(err)
	}
	return web.Created(map[string]any{"data": detail})
}

// Destroy removes a member, or lets someone leave. Their balance must be zero first, and
// the owner stays (they can delete the group instead).
func Destroy(r *web.Request) *web.Response {
	group, me, err := groups.Load(r)
	if err != nil {
		return groups.Fail(err)
	}
	id, err := r.PathInt("member")
	if err != nil {
		return web.Fail(err)
	}
	member, err := model.Query[models.GroupMember]().WhereEq("group_id", group.ID).WhereEq("id", int64(id)).First(r)
	if db.IsNotFound(err) {
		return web.Abort(http.StatusNotFound)
	}
	if err != nil {
		return web.Fail(err)
	}
	user := r.User[models.User]()

	switch {
	case member.Role == models.RoleOwner:
		return web.Invalid("member", "The group's creator can't leave. Delete the group instead.")
	case member.ID != me.ID && me.Role != models.RoleOwner:
		return web.JSON(map[string]string{"message": "Only the group's creator can remove other people."}).WithStatus(http.StatusForbidden)
	}
	b, err := actions.Balances(r, group)
	if err != nil {
		return web.Fail(err)
	}
	if b.Net[member.ID] != 0 {
		return web.Invalid("member", fmt.Sprintf("%s still has a balance of %s in this group. Settle up first.", member.Name, actions.FormatPaise(b.Net[member.ID])))
	}
	involved, err := model.Query[models.GroupSplit]().WhereEq("member_id", member.ID).Exists(r)
	if err != nil {
		return web.Fail(err)
	}
	if involved {
		return web.Invalid("member", fmt.Sprintf("%s is part of expenses in this group, so they can't be removed. Their balance is settled, so you can leave them in.", member.Name))
	}

	if err := model.Delete(r, &member); err != nil {
		return web.Fail(err)
	}
	summary := fmt.Sprintf("%s removed %s", me.Name, member.Name)
	if member.ID == me.ID {
		summary = fmt.Sprintf("%s left the group", me.Name)
	}
	_ = actions.Log(r, user, group.ID, "member_removed", nil, summary)
	return web.NoContent()
}
