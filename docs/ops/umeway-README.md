# umeway.github.io

Our small shared site. `/trails/` is the friends' trail viewer, deployed from here. `/ume/`, the calendar, is a
separate repo ([umeway/ume](https://github.com/umeway/ume)) with its own Pages site.

`/trails/` opens only with a link, `https://umeway.github.io/trails/#<token>`. The page reads our relay live, and
answers only while the share is on and unexpired; otherwise it says 「リンクを確認してください」 or 「この共有は終了しました」.
Search engines are asked to stay away (`robots.txt`, `noindex`). Nothing about the trails is stored here: the viewer's
code lives in [huangwaylon/fitness](https://github.com/huangwaylon/fitness) (`app/src/pub/`), and the workflow
`publish.yml` builds it from the commit live on the fitness site and deploys it with this repo's own pages, nightly
and by hand (Actions › Publish › Run workflow). No secrets. Settings › Pages › Source: **GitHub Actions**.
