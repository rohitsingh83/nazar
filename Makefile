.PHONY: install dev test docker-build docker-run deploy

install:
	python -m pip install -r requirements-dev.txt

dev:            ## run locally with auto-reload (reads .env)
	uvicorn app.main:app --reload --port 8080 --env-file .env

test:
	python -m pytest -q

docker-build:
	docker build -t nazar .

docker-run:     ## run the container locally with your .env
	docker run --rm -p 8080:8080 --env-file .env nazar

deploy:
	./deploy.sh
