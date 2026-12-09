package me

import (
	"go.laravel.com/web"

	"app/models"
)

func Show(r *web.Request) *web.Response {
	return web.JSON(map[string]any{"data": r.User[models.User]()})
}
