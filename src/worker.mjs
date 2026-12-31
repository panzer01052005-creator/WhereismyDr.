import './cf-shim.mjs';
import { httpServerHandler } from 'cloudflare:node';
import app from '../server/index.js';

const rawSitePages = import.meta.glob('../site/*.html', {
  query: '?raw',
  import: 'default',
  eager: true
});

const siteHtmlMap = Object.fromEntries(
  Object.entries(rawSitePages).map(([fullPath, html]) => {
    const fileName = fullPath.split('/').pop();
    return [fileName, html];
  })
);

app.set('wmdSiteHtml', siteHtmlMap);
app.listen(3000);

export default httpServerHandler({ port: 3000 });
