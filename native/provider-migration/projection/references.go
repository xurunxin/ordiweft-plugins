package projection

import _ "embed"

//go:embed reference_profiles.json
var referenceProfiles string

// ReferenceProfiles supplies fallback constraints for saved model versions.
// The live model contract always wins over these legacy constraints.
func ReferenceProfiles() string { return referenceProfiles }
