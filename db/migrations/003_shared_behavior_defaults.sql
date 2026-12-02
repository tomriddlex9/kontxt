-- Safe global behavior defaults are readable by authenticated application transactions.
-- They contain no keys, connection strings, model credentials, or employee data.
CREATE POLICY authenticated_settings_defaults ON studio_document FOR SELECT
  USING (kind = 'settings' AND object_id = 'defaults'
    AND COALESCE(current_setting('app.user_id', true), '') <> '');
