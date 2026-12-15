# Dabino presentation and video

The PDF and Hyperframes composition share the editable English [story and narration](story.mjs). Most screenshots come from the local demo with synthetic records. The closing frame uses the public sign-in page at dabino.ir. The video animates the architecture and product screenshots with English narration.

From the repository root, render the PDF and generate the Hyperframes composition with installed Google Chrome and FFmpeg.

```powershell
node frontend/scripts/render-showcase.mjs
$env:HYPERFRAMES_BROWSER_PATH = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
npx hyperframes@0.10.46 render docs/presentation/showcase --fps 24 --workers 2 --quality looks --output docs/presentation/dabino-product-walkthrough.mp4
```

The edited narration can be regenerated with `node frontend/scripts/narrate-showcase.mjs` on Windows with the Microsoft Zira voice and FFmpeg. Run `node frontend/scripts/capture-showcase.mjs` against a fresh loopback demo stack on port 8097 to refresh the product images. The capture script writes fixture customers, servers, charges, and one cross-customer IP transfer.
