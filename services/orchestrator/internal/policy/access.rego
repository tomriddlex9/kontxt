package contextstudio.gateway

import rego.v1

default allow := false

allow if {
 input.principal.sub != ""
 input.mode in {"live", "test"}
 some domain in input.context_domains
 domain in input.principal.domains
 some role in input.context_callers
 role in input.principal.roles
 subject_allowed
 mode_allowed
 not synthetic_live
 fields_allowed
}

subject_allowed if input.employee_id == input.principal.employee_id
subject_allowed if {
 some role in input.principal.roles
 role in {"admin", "domain_admin", "context_owner", "reviewer"}
}

mode_allowed if input.mode == "live"
mode_allowed if {
 input.mode == "test"
 some role in input.principal.roles
 role in {"admin", "domain_admin", "context_owner", "reviewer"}
}

synthetic_live if {
 input.mode == "live"
 startswith(input.employee_id, "TEST_")
}

fields_allowed if {
 some grant in input.grants
 grant.data_product == input.data_product
 grant.mode == input.mode
 every field in input.fields { field in grant.fields }
}
