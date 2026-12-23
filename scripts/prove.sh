#!/usr/bin/env bash
# Packs PerfectLine SEO as npm would, installs that package in an empty folder, and
# runs it on a small site: first whole, then broken on purpose.
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

cd "$root"
npm run --silent build
npm pack --silent --ignore-scripts --pack-destination "$tmp" >/dev/null
mkdir -p "$tmp/app/site/about"
cd "$tmp/app"
npm init -y >/dev/null
npm install --silent --ignore-scripts --no-audit --no-fund "$tmp"/perfectline-io-seo-*.tgz

page() {
  cat <<HTML
<!doctype html><html lang="en"><head><title>A page for the proof</title>
<meta name="description" content="A small page that PerfectLine SEO is tried on, with a price in it.">
<link rel="canonical" href="https://example.com$1"></head>
<body><main><h1>Proof</h1><p>It costs <b>\$29</b>. <a href="/about/">About</a></p></main></body></html>
HTML
}
page / >site/index.html
page /about/ >site/about/index.html

n=0
expect() {
  local want=$1 what=$2 got=0
  shift 2
  "$@" >"$tmp/out" 2>&1 || got=$?
  if [ "$got" != "$want" ]; then
    echo "FAIL: $what: exit $got, expected $want"
    cat "$tmp/out"
    exit 1
  fi
  n=$((n + 1))
  echo "ok: $what"
}
tool=./node_modules/.bin/pl-seo

expect 1 "a site without the files fails" "$tool" check site
expect 0 "build writes them and passes" "$tool" build site
expect 0 "a second build passes" "$tool" build site
expect 0 "check passes" "$tool" check site
expect 1 "--strict fails on warnings" "$tool" check site --strict
sed -i.bak 's/\$29/$39/' site/index.html
expect 1 "a price changed only on the page is caught" "$tool" check site
grep -q '1 word missing (\$39), 1 word not on the page (\$29)' "$tmp/out"
expect 0 "build renews the twin" "$tool" build site
grep -q '\$39' site/index.md
echo "By hand" >site/llms.txt
"$tool" build site >/dev/null
[ "$(cat site/llms.txt)" = "By hand" ]
rm -r site/about
expect 1 "a sitemap with a page that is gone is caught" "$tool" check site
expect 2 "a folder that isn't there" "$tool" check nowhere
echo "$n of $n"
