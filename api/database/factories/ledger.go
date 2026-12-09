package factories

import (
	"go.laravel.com/date"
	"go.laravel.com/factory"

	"app/models"
)

// Contact and Entry need an owner: pass a state such as `func(c *models.Contact) { c.UserID = user.ID }`...
var Contact = factory.New(func(fake *factory.Faker) models.Contact {
	return models.Contact{Name: fake.FirstName()}
})

var Entry = factory.New(func(fake *factory.Faker) models.Entry {
	return models.Entry{
		Type:        fake.Pick(models.Gave, models.Got),
		AmountPaise: fake.Pick[int64](10_000, 50_000, 150_000),
		EntryDate:   date.Of(fake.Now()),
	}
})
