package migrations

import "go.laravel.com/db"

var All = []db.Migration{
	{Name: "0001_01_01_000000_create_users_table", Run: createUsersTable},
	{Name: "0001_01_01_000001_create_cache_table", Run: createCacheTable},
	{Name: "0001_01_01_000002_create_jobs_table", Run: createJobsTable},
	{Name: "2026_12_08_000001_create_api_tokens_table", Run: createAPITokensTable},
	{Name: "2026_12_08_000002_create_contacts_table", Run: createContactsTable},
	{Name: "2026_12_08_000003_create_entries_table", Run: createEntriesTable},
	{Name: "2026_12_11_000001_create_email_codes_table", Run: createEmailCodesTable},
	{Name: "2026_12_11_000002_create_group_tables", Run: createGroupTables},
}
