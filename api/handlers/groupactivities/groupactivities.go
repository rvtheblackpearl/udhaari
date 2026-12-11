// Package groupactivities shows a group's history.
package groupactivities

import (
	"go.laravel.com/model"
	"go.laravel.com/web"

	"app/handlers/groups"
	"app/models"
)

type ActivityView struct {
	models.GroupActivity
	// CanUndo marks a deleted expense that can still be restored.
	CanUndo bool `json:"can_undo"`
}

func Index(r *web.Request) *web.Response {
	group, _, err := groups.Load(r)
	if err != nil {
		return groups.Fail(err)
	}
	items, err := model.Query[models.GroupActivity]().WhereEq("group_id", group.ID).OrderByDesc("id").Limit(100).Get(r)
	if err != nil {
		return web.Fail(err)
	}

	deleted := map[int64]bool{}
	gone, err := model.Query[models.GroupExpense]().WhereEq("group_id", group.ID).WhereNotNull("deleted_at").Get(r)
	if err != nil {
		return web.Fail(err)
	}
	for _, e := range gone {
		deleted[e.ID] = true
	}

	out := make([]ActivityView, len(items))
	undoable := map[int64]bool{}
	for i, a := range items {
		v := ActivityView{GroupActivity: a}
		// Only the latest "deleted" line of a still-deleted expense offers undo.
		if a.Kind == "expense_deleted" && a.SubjectID != nil && deleted[*a.SubjectID] && !undoable[*a.SubjectID] {
			v.CanUndo = true
			undoable[*a.SubjectID] = true
		}
		out[i] = v
	}
	return web.JSON(map[string]any{"data": out})
}
