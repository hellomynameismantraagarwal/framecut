// Live browser acceptance test. Requires Playwright, Chrome, and a running server.
const assert = require("node:assert/strict")
const { chromium } = require("playwright")

async function main() {
  const base = process.env.FRAMECUT_URL || "http://127.0.0.1:8000"
  const source = process.argv[3] || "https://www.youtube.com/watch?v=YE7VzlLtp-4"
  const output = process.argv[2] || "big-buck-bunny-65-72.mp4"
  const browser = await chromium.launch({ channel: "chrome", headless: true })
  try {
    const page = await browser.newPage({ acceptDownloads: true })
    const button = name => page.getByRole("button", { name, exact: true })
    const posts = []
    page.on("requestfailed", req => {
      if (new URL(req.url()).hostname.endsWith(".googlevideo.com"))
        console.log("YouTube stream request:", req.failure()?.errorText)
    })
    page.on("response", res => {
      if (res.status()>=400 && new URL(res.url()).hostname.endsWith(".googlevideo.com"))
        console.log("YouTube stream response:", res.status())
    })
    page.on("request", req => {
      if (req.method() === "POST" && req.url().startsWith(base)) posts.push(req)
    })
    await page.goto(base)
    await page.getByLabel("YouTube URL").fill(source)
    await button("Load video").click()
    await page.getByLabel("In point", { exact: true }).fill("01:05")
    await page.getByLabel("Out point", { exact: true }).fill("01:12")
    assert.equal(await page.getByLabel("File format").inputValue(), "mp4")
    await page.waitForFunction(()=>document.querySelector("#quality")?.options.length>1,null,{timeout:100000})
    await page.getByLabel("Quality",{exact:true}).selectOption({index:1})
    assert.equal(await button("Upload video").count(), 0)
    let importedPreview = false
    try {
      await page.locator(".yt-box iframe").waitFor()
      await button("Play").click()
      await page.waitForFunction(() => document.querySelector(".yt-box iframe") &&
        !document.querySelector(".transport-time").textContent.includes("—"), null, {timeout:25000})
      await button("Preview selection").click()
      await page.waitForFunction(() => /01:0[6-9]/.test(document.querySelector(".transport-time b").textContent), null, { timeout: 12000 })
      await page.waitForFunction(() => document.querySelector(".prev-sel")?.textContent==="Preview selection" &&
        document.querySelector(".transport-time b").textContent.startsWith("01:12"), null, {timeout:20000})
      console.log("Embedded selection advanced from 01:05 and stopped at 01:12.")
    } catch (err) {
      console.log("Preview check:", err.message, await page.locator(".transport-time").innerText(),
        await page.locator(".notice").allTextContents())
      await button("Preview imported range").click({timeout:45000})
      await page.getByRole("heading",{name:"Selection preview",exact:true}).waitFor({timeout:330000})
      const preview=page.locator(".result video")
      await preview.evaluate(v=>v.play())
      await page.waitForFunction(()=>document.querySelector(".result video")?.ended,null,{timeout:14000})
      assert.ok(Math.abs(await preview.evaluate(v=>v.duration)-7)<.1)
      await button("Close dialog").click()
      importedPreview=true
      console.log("Imported seven-second range played to completion.")
    }
    const ready = page.waitForEvent("download", { timeout: 335000 })
    const failure = page.waitForResponse(async res => {
      if (!/\/api\/exports\/[0-9a-f]+$/.test(res.url())) return false
      return (await res.json()).status === "failed"
    }, { timeout: 335000 }).then(async res => { throw new Error((await res.json()).error) })
    const finished = Promise.race([ready, failure])
    await button("Export video clip").click()
    const file = await finished
    await file.saveAs(output)
    await button("Preview").click()
    const player = page.locator(".result video")
    await player.evaluate(el => el.play())
    await page.waitForFunction(() => document.querySelector(".result video")?.currentTime > .15)
    const duration = await player.evaluate(el => el.duration)
    assert.ok(Math.abs(duration - 7) < .1, "Unexpected playback duration: " + duration)
    assert.equal(posts.length, importedPreview?2:1)
    const request = posts.at(-1).postDataJSON()
    assert.equal(request.source, source)
    assert.equal(request.start, 65)
    assert.equal(request.end, 72)
    console.log("Downloaded and played", output, "duration", duration, "seconds.")
  } finally {
    await browser.close()
  }
}

main().catch(err => { console.error(err.message); process.exitCode = 1 })
