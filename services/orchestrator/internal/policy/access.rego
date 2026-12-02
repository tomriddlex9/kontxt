package contextstudio.gateway

import rego.v1

default allow := false

allow if {
 input.principal.sub != ""
 input.mode in {"live", "test"}
 some domain in input.context_domains
 domain in input.principal.domains
 caller_allowed
 subject_allowed
 mode_allowed
 not synthetic_live
 fields_allowed
}

machine if input.principal.caller_kind in {"app", "agent"}
caller_allowed if { not machine; some role in input.context_callers; role in input.principal.roles }
caller_allowed if { machine; input.principal.sub in input.context_callers; input.context_id in input.principal.allowed_contexts; count(input.principal.roles)==0 }
subject_allowed if { not machine; input.employee_id == input.principal.employee_id }
subject_allowed if { machine; input.employee_id in input.principal.employee_ids }
subject_allowed if {
 not machine
 some role in input.principal.roles
 role in {"admin", "domain_admin", "context_owner", "reviewer"}
}

mode_allowed if input.mode == "live"
mode_allowed if {
 input.mode == "test"
 not machine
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
