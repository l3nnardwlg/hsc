package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestServeOpenAPIValidJSONAndPaths(t *testing.T) {
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/api/v1/openapi.json", nil)
	serveOpenAPI(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", rec.Code)
	}
	var doc struct {
		OpenAPI string                            `json:"openapi"`
		Paths   map[string]map[string]interface{} `json:"paths"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &doc); err != nil {
		t.Fatalf("openapi.json invalid JSON: %v", err)
	}
	if doc.OpenAPI != "3.1.0" {
		t.Errorf("openapi = %q, want 3.1.0", doc.OpenAPI)
	}
	required := []string{
		"/healthz",
		"/readyz",
		"/api/v1/auth/me",
		"/api/v1/auth/device/start",
		"/api/v1/auth/device/token",
		"/api/v1/houses/{house}",
		"/api/v1/houses/{house}/stacks/{stack}/chips/{chip}",
	}
	for _, p := range required {
		if _, ok := doc.Paths[p]; !ok {
			t.Errorf("OpenAPI spec missing path %q", p)
		}
	}
	if _, ok := doc.Paths["/api/v1/houses/{house}/stacks/{stack}/chips/{chip}"]["delete"]; !ok {
		t.Errorf("OpenAPI spec missing DELETE on chip path")
	}
	if _, ok := doc.Paths["/api/v1/houses/{house}"]["patch"]; !ok {
		t.Errorf("OpenAPI spec missing PATCH on house path")
	}
}
