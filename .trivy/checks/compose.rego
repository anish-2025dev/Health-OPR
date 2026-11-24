# METADATA
# title: Docker Compose safety rules (Health-OPR)
# description: >-
#   Project rules for docker-compose.yml and deploy/oracle/docker-compose.yml (QA Q3). Trivy has no
#   built-in Compose checks, so these cover what matters for this stack.
# scope: package
# schemas:
#   - input: schema["yaml"]
# custom:
#   id: HOS-COMPOSE
#   avd_id: HOS-COMPOSE
#   severity: HIGH
#   short_code: compose-safety
#   recommended_action: See the message for each finding.
#   input:
#     selector:
#       - type: yaml
package user.healthos.compose

import rego.v1

services := object.get(input, "services", {})

# Only Compose files have a top-level `services` map of objects with an image or a build.
is_compose if {
	count(services) > 0
	some name
	is_object(services[name])
}

data_services := {"db", "postgres", "redis"}

deny contains msg if {
	is_compose
	some name
	services[name].privileged == true
	msg := sprintf("service %q runs privileged; remove `privileged: true`", [name])
}

deny contains msg if {
	is_compose
	some name
	services[name].network_mode == "host"
	msg := sprintf("service %q uses the host network; use a Compose network", [name])
}

deny contains msg if {
	is_compose
	some name
	some volume in services[name].volumes
	contains(sprintf("%v", [volume]), "docker.sock")
	msg := sprintf("service %q mounts the Docker socket (root on the host)", [name])
}

deny contains msg if {
	is_compose
	some name
	some cap in object.get(services[name], "cap_add", [])
	upper(cap) in {"ALL", "SYS_ADMIN", "NET_ADMIN", "SYS_PTRACE"}
	msg := sprintf("service %q adds the dangerous capability %s", [name, cap])
}

# The database and Redis must never be reachable from other machines: no published port, or one bound
# to 127.0.0.1 (development only).
deny contains msg if {
	is_compose
	some name in data_services
	some port in object.get(object.get(services, name, {}), "ports", [])
	not startswith(sprintf("%v", [port]), "127.0.0.1:")
	msg := sprintf("service %q publishes %v on every network interface; bind it to 127.0.0.1 or remove it", [name, port])
}

# Third-party images need an explicit version tag (our own images, built here, are exempt).
deny contains msg if {
	is_compose
	some name
	image := services[name].image
	not services[name].build
	not image_is_pinned(image)
	msg := sprintf("service %q uses image %q without a version tag", [name, image])
}

image_is_pinned(image) if contains(image, "@sha256:")

image_is_pinned(image) if {
	parts := split(image, "/")
	last := parts[count(parts) - 1]
	contains(last, ":")
	not endswith(last, ":latest")
}
