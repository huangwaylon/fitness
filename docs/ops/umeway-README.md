# umeway.github.io

Our small shared site: the friends' viewer of our trips, trails and calendars, deployed from here at the root. `/ume/`, the
calendar, is a separate repo ([umeway/ume](https://github.com/umeway/ume)) with its own Pages site.

The viewer opens only with a link, `https://umeway.github.io/#<token>`. The page reads our relay live, and answers only
while the share is on and unexpired; otherwise it says 「このリンクは使えません」 or that it has expired. Search engines
are asked to stay away (`robots.txt`: `Disallow: /`, `noindex`). Nothing about the trips or trails is stored here: the
viewer's code lives in [huangwaylon/fitness](https://github.com/huangwaylon/fitness) (`app/src/pub/`), and the workflow
`publish.yml` builds it from the commit live on the fitness site and deploys it over this repo's own files, nightly
and by hand (Actions › Publish › Run workflow). No secrets. Settings › Pages › Source: **GitHub Actions**.
