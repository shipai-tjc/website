"""Publish the most recent public article metadata without traversing the full archive."""
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from update_prping import extract, get_page

DATA = Path(__file__).resolve().parents[1] / "data"
RECENT = DATA / "bible-recent.json"
LIMIT = 12


def fetch_recent(source, base):
    feed = get_page(1, LIMIT, base=base)
    posts = extract(feed, base=base, source=source)
    if not posts or len(posts) != min(LIMIT, int(feed["openSearch$totalResults"]["$t"])):
        raise ValueError("Incomplete recent feed")
    return posts


def main():
    sources = json.loads((DATA / "bible-posts.json").read_text())["sources"]
    previous = json.loads(RECENT.read_text())["posts"] if RECENT.exists() else []
    combined = []
    failures = []
    with ThreadPoolExecutor(max_workers=len(sources)) as pool:
        tasks = {source: pool.submit(fetch_recent, source, base) for source, base in sources}
        for source, task in tasks.items():
            try:
                combined.extend(task.result())
            except Exception as error:
                failures.append(source)
                print(f"{source}: {error}", file=sys.stderr)
                combined.extend(p for p in previous if p["source"] == source)
    if len(failures) == len(sources):
        return 1
    combined.sort(key=lambda p: (p["date"], p["source"], p["url"]), reverse=True)
    if combined != previous:
        temp = RECENT.with_suffix(".tmp")
        temp.write_text(json.dumps({"posts": combined}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        temp.replace(RECENT)
    return int(bool(failures))


if __name__ == "__main__":
    sys.exit(main())
