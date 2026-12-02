env "local" {
  url = getenv("MIGRATION_DATABASE_URL")
  migration { dir = "file://db/migrations" }
}
