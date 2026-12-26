declare namespace App {
    interface Locals {
        /** From the Cloudflare adapter. Missing while pages are prerendered. */
        runtime?: import('@astrojs/cloudflare').Runtime['runtime'];
    }
}
