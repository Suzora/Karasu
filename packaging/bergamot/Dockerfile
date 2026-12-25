# Debian's own compiler and what Mozilla's build steps for the Bergamot engine need.
FROM debian:trixie-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979
# Packages come from the archive of one day, so the same file gives the same compiler next year.
RUN sed -i -e 's#^URIs: http://deb.debian.org/debian$#URIs: http://snapshot.debian.org/archive/debian/20261218T000000Z#' \
           -e 's#^URIs: http://deb.debian.org/debian-security$#URIs: http://snapshot.debian.org/archive/debian-security/20261218T000000Z#' /etc/apt/sources.list.d/debian.sources \
 && printf 'Acquire::Check-Valid-Until "false";\nAcquire::Retries "5";\n' > /etc/apt/apt.conf.d/99snapshot \
 && apt-get update -qq && apt-get install -y -qq --no-install-recommends ca-certificates git cmake make python3 emscripten nodejs > /dev/null && rm -rf /var/lib/apt/lists/*
RUN mkdir -p /builds/worker/checkouts && chmod 777 /builds/worker /builds/worker/checkouts
ENV IS_DOCKER=1 LANG=C.UTF-8
