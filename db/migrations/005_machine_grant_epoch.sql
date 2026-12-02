-- Keep authorization epochs exact in JSON/protobuf Struct as well as SQL.
ALTER TABLE studio_api_client ALTER COLUMN grant_version TYPE bigint;
ALTER TABLE studio_api_client ADD CONSTRAINT machine_grant_json_safe
    CHECK (grant_version <= 9007199254740991);
