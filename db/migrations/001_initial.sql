-- Context Studio local schema. Apply once through app.db migrate.
CREATE TABLE studio_audit_event (
	id SERIAL NOT NULL, 
	actor VARCHAR(100) NOT NULL, 
	action VARCHAR(100) NOT NULL, 
	object_ref VARCHAR(200) NOT NULL, 
	domain VARCHAR(80) NOT NULL, 
	at VARCHAR(40) NOT NULL, 
	previous_hash VARCHAR(64) NOT NULL, 
	hash VARCHAR(64) NOT NULL, 
	detail JSON NOT NULL, 
	PRIMARY KEY (id)
);

CREATE TABLE studio_document (
	id VARCHAR(200) NOT NULL, 
	kind VARCHAR(40) NOT NULL, 
	object_id VARCHAR(150) NOT NULL, 
	domain VARCHAR(80) NOT NULL, 
	owner_id VARCHAR(100), 
	document JSON NOT NULL, 
	PRIMARY KEY (id), 
	UNIQUE (kind, object_id)
);

CREATE INDEX ix_studio_document_kind ON studio_document (kind);
CREATE INDEX ix_studio_document_domain ON studio_document (domain);
CREATE TABLE studio_login_throttle (
	key VARCHAR(64) NOT NULL, 
	failures INTEGER NOT NULL, 
	blocked_until VARCHAR(40), 
	PRIMARY KEY (key)
);

CREATE TABLE studio_user (
	id VARCHAR(80) NOT NULL, 
	email VARCHAR(320) NOT NULL, 
	name VARCHAR(160) NOT NULL, 
	employee_id VARCHAR(80), 
	password_hash TEXT NOT NULL, 
	roles JSON NOT NULL, 
	domains JSON NOT NULL, 
	active BOOLEAN NOT NULL, 
	must_change_password BOOLEAN NOT NULL, 
	created_at VARCHAR(40) NOT NULL, 
	PRIMARY KEY (id)
);

CREATE UNIQUE INDEX ix_studio_user_email ON studio_user (email);
CREATE TABLE studio_context (
	id VARCHAR(100) NOT NULL, 
	domain VARCHAR(80) NOT NULL, 
	owner_id VARCHAR(80) NOT NULL, 
	live_version VARCHAR(80), 
	current_version VARCHAR(80) NOT NULL, 
	document JSON NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(owner_id) REFERENCES studio_user (id)
);

CREATE INDEX ix_studio_context_domain ON studio_context (domain);
CREATE TABLE studio_session (
	token_hash VARCHAR(64) NOT NULL, 
	user_id VARCHAR(80) NOT NULL, 
	expires_at VARCHAR(40) NOT NULL, 
	created_at VARCHAR(40) NOT NULL, 
	PRIMARY KEY (token_hash), 
	FOREIGN KEY(user_id) REFERENCES studio_user (id)
);

CREATE INDEX ix_studio_session_user_id ON studio_session (user_id);
CREATE TABLE studio_agent_event (
	id SERIAL NOT NULL, 
	run_id VARCHAR(100) NOT NULL, 
	context_id VARCHAR(100) NOT NULL, 
	version VARCHAR(80) NOT NULL, 
	kind VARCHAR(40) NOT NULL, 
	document JSON NOT NULL, 
	created_at VARCHAR(40) NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(context_id) REFERENCES studio_context (id)
);

CREATE INDEX ix_studio_agent_event_run_id ON studio_agent_event (run_id);
CREATE TABLE studio_context_version (
	id VARCHAR(180) NOT NULL, 
	context_id VARCHAR(100) NOT NULL, 
	version VARCHAR(80) NOT NULL, 
	state VARCHAR(40) NOT NULL, 
	revision INTEGER NOT NULL, 
	document JSON NOT NULL, 
	assembly JSON NOT NULL, 
	manifest JSON, 
	PRIMARY KEY (id), 
	UNIQUE (context_id, version), 
	FOREIGN KEY(context_id) REFERENCES studio_context (id)
);

CREATE INDEX ix_studio_context_version_context_id ON studio_context_version (context_id);
CREATE TABLE studio_run (
	id VARCHAR(100) NOT NULL, 
	context_id VARCHAR(100) NOT NULL, 
	version VARCHAR(80) NOT NULL, 
	caller_id VARCHAR(80) NOT NULL, 
	employee_id VARCHAR(80) NOT NULL, 
	domain VARCHAR(80) NOT NULL, 
	created_at VARCHAR(40) NOT NULL, 
	document JSON NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(context_id) REFERENCES studio_context (id), 
	FOREIGN KEY(caller_id) REFERENCES studio_user (id)
);

CREATE INDEX ix_studio_run_context_id ON studio_run (context_id);
CREATE INDEX ix_studio_run_domain ON studio_run (domain);
CREATE INDEX ix_studio_run_caller_id ON studio_run (caller_id);
