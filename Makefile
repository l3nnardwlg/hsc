.PHONY: all build build-server build-cli build-sim test test-go test-console vet console-build docker-up docker-down clean

BIN_DIR ?= bin

all: test build

build: build-server build-cli build-sim

build-server:
	go build -o $(BIN_DIR)/hsc-server ./cmd/hsc-server

build-cli:
	go build -o $(BIN_DIR)/hsc ./cmd/hsc

build-sim:
	go build -o $(BIN_DIR)/hsc-sim ./cmd/hsc-sim

vet:
	go vet ./...

test: test-go test-console

test-go:
	go test -count=1 ./...

test-console:
	cd console && npm run typecheck && npm test

console-build:
	cd console && npm ci && npm run build

docker-up:
	docker compose up -d --build

docker-down:
	docker compose down

clean:
	rm -rf $(BIN_DIR) console/dist
