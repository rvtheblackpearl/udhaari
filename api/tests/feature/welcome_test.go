package feature_test

import (
	"testing"

	"app/tests"
)

// The API serves no web pages; the starter welcome page was removed.
func TestTheApiServesNoWebPages(t *testing.T) {
	client := tests.New(t)

	client.Get("/").AssertStatus(404)
}
