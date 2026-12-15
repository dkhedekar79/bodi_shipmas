// Old extension pages (Focus Studio, Settings) now live on the Bodi website. Send people there.
import { SITE_URL } from "../lib/api.js";

const path = document.currentScript?.dataset.path || document.querySelector("script[data-path]")?.dataset.path || "/dashboard";
const url = new URL(path, SITE_URL).href;
document.getElementById("go").href = url;
location.replace(url);
