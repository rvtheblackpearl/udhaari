package apitokens

import (
	"go.laravel.com/model"
	"go.laravel.com/web"

	"app/models"
)

// Destroy signs the user out of every device by revoking all of their tokens...
func Destroy(r *web.Request) *web.Response {
	user := r.User[models.User]()

	if _, err := model.Query[models.APIToken]().WhereEq("user_id", user.ID).Delete(r); err != nil {
		return web.Fail(err)
	}

	return web.NoContent()
}
