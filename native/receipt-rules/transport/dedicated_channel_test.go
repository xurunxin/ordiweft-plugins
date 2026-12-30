package transport

import "testing"

func TestDedicatedChannelTransport(t *testing.T) {
	for _, v := range []struct {
		id, route               string
		dns                     int
		renew, review, complete bool
	}{
		{"jimeng", "cli", 2, false, false, true},
		{"volcengine-ark", "api", 0, false, true, true},
		{"minimax-design", "subscription", 1, true, false, false},
		{"minimax-api", "api", 0, true, false, false},
	} {
		profile, ok := ChannelPolicy(v.id)
		if !ok || DedicatedRoute(v.id) != v.route || (len(profile.Slots) > 0) != (v.route == "api") || (profile.SubscriptionRoute != "" && profile.SubscriptionRoute != v.route) {
			t.Fatalf("profile mismatch: %+v", v)
		}
		pkg := "ordiweft-migrations/" + v.id
		task := TaskPolicy(pkg, v.id, "video.generate", false)
		if len(task.SystemDNSHosts) != v.dns || task.RenewReferences != v.renew || TaskPolicy(pkg, v.id, "video.generate", true).RenewReferences || TaskPolicy(pkg, v.id, "image.generate", false).RenewReferences {
			t.Fatal(v.id, "transport mismatch")
		}
		if other := TaskPolicy("external/"+v.id, v.id, "video.generate", false); len(other.SystemDNSHosts) != 0 || other.RenewReferences || other.taskDeadline {
			t.Fatal(v.id, "plugin impersonation")
		}
		if review, ok := ReferenceReview(v.id, "video.generate", map[string]any{"channel": v.route}, false, "ark-api"); ok != v.review || review.Optional {
			t.Fatal(v.id, "review mismatch")
		}
		for _, route := range []string{"api", "cli", "subscription", "auto"} {
			if ValidCompletionRoute(v.id, route) != (v.complete && v.route == route) {
				t.Fatal(v.id, route, "invalid completion permission")
			}
		}
	}
}
