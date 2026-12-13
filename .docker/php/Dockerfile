# Local development image for the Symfony API.
# Apache + mod_php so the production .htaccess rewrites (symfony/apache-pack) run locally.
# Keep the PHP minor version in line with the hosting account, which runs one PHP version for every site.
FROM php:8.3-apache

ARG UID=1000
ARG GID=1000

COPY --from=mlocati/php-extension-installer:2 /usr/bin/install-php-extensions /usr/local/bin/
COPY --from=composer:2 /usr/bin/composer /usr/local/bin/composer

RUN apt-get update \
 && apt-get install -y --no-install-recommends git unzip \
 && rm -rf /var/lib/apt/lists/* \
 && install-php-extensions pdo_mysql intl zip opcache pcov \
 && a2enmod rewrite headers \
 && groupadd -g "${GID}" app \
 && useradd -u "${UID}" -g app -m app

# Apache runs as the host user so files Symfony writes to var/ stay editable on the host.
ENV APACHE_RUN_USER=app \
    APACHE_RUN_GROUP=app \
    COMPOSER_HOME=/tmp/composer

COPY vhost.conf /etc/apache2/sites-available/000-default.conf
COPY php.ini /usr/local/etc/php/conf.d/zz-app.ini

WORKDIR /app/backend
