# PHP image of the local stack plus Node: the tools the o2switch controller uses to build a
# release (Composer, npm, Git). Used by `make deploy-test`; CI installs the same tools directly.
ARG PHP_IMAGE=aos-php
FROM node:24-bookworm-slim AS node
FROM ${PHP_IMAGE}
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s /usr/local/lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
 && ln -s /usr/local/lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx \
 && git config --system --add safe.directory '*'
