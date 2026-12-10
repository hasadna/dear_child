import pg from 'pg';
import Fastify, { FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import path from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { AppConfig, loadConfig } from './config/env.js';
import { buildMetaEnvelope } from './config/meta-envelope.js';
import {
  DaycareRepository,
  InMemoryDaycareRepository,
  PostgresDaycareRepository,
} from './db/daycare-repository.js';
import { registerMcpRoutes } from './mcp/mcp-server.js';
import { registerAdminRoutes } from './routes/admin-routes.js';
import { registerAuthAndReportsRoutes } from './routes/auth-and-reports-routes.js';
import {
  encodeCompactMapPins,
  MapPinsResponseCache,
} from './routes/map-pins-cache.js';
import { registerPublicRoutes } from './routes/public-routes.js';
import {
  AuthVerifiers,
  createProductionAuthVerifiers,
} from './security/external-verifiers.js';

export interface BuildServerOptions {
  config?: AppConfig;
  repository?: DaycareRepository;
  verifiers?: AuthVerifiers;
}

export async function buildServer(
  options: BuildServerOptions | AppConfig = {}
): Promise<FastifyInstance> {
  const isConfigOnly = 'port' in options && 'secretPepper' in options;
  const config: AppConfig = isConfigOnly
    ? (options as AppConfig)
    : (options as BuildServerOptions).config || loadConfig();

  let managedPools: pg.Pool[] = [];
  let repository: DaycareRepository;
  if (!isConfigOnly && (options as BuildServerOptions).repository) {
    repository = (options as BuildServerOptions).repository!;
  } else if (config.nodeEnv === 'test') {
    repository = new InMemoryDaycareRepository();
  } else {
    const roPool = new pg.Pool({ connectionString: config.databasePublicRoUrl });
    const writePool = new pg.Pool({
      connectionString: config.databaseBackendWriteUrl,
    });
    managedPools = [roPool, writePool];
    repository = new PostgresDaycareRepository(roPool, writePool);
  }

  const verifiers: AuthVerifiers =
    (!isConfigOnly && (options as BuildServerOptions).verifiers) ||
    createProductionAuthVerifiers({
      googleClientId: config.googleClientId,
      turnstileSecretKey: config.turnstileSecretKey,
      nodeEnv: config.nodeEnv,
    });

  const app = Fastify({
    logger: config.nodeEnv !== 'test',
    trustProxy: true,
  });

  await app.register(cors, {
    origin: true,
    credentials: true,
  });

  await app.register(cookie);

  // 1. Health & Readiness Endpoint for hasadna-k8s probes
  app.get('/api/v1/health', async () => {
    return {
      status: 'ok',
      service: 'dear-child-backend',
      active_school_year: config.activeSchoolYear,
      google_client_id: config.googleClientId || null,
      meta: buildMetaEnvelope(),
    };
  });

  const mapPinsCache = new MapPinsResponseCache();

  // 2. Public Read-Only REST API Endpoints (app_public_ro)
  await registerPublicRoutes(app, repository, config.activeSchoolYear, mapPinsCache);

  // 3. Zero-PII Auth, Blind Upsert, Blind Withdraw, Corrections & Feedback Endpoints (app_backend_write)
  await registerAuthAndReportsRoutes(
    app,
    repository,
    config,
    verifiers,
    mapPinsCache
  );

  // 3b. Admin Moderation Endpoints (Zero-Email Google sub SHA-256 allowlist)
  await registerAdminRoutes(app, repository, config, mapPinsCache);

  // 4. MCP Server Endpoints (/mcp — yaldi-hayakar-mcp, Read-Only app_public_ro)
  await registerMcpRoutes(app, repository, config.activeSchoolYear);

  // 5. Static Frontend Serving for unified container topology on hasadna-k8s (D-38)
  const staticDir =
    config.frontendStaticDir ||
    path.resolve(process.cwd(), '../frontend/dist');
  if (existsSync(staticDir)) {
    const indexHtmlPath = path.join(staticDir, 'index.html');
    const cachedIndexHtml = existsSync(indexHtmlPath)
      ? readFileSync(indexHtmlPath, 'utf8')
      : null;

    const escapeHtmlAttr = (str: string): string =>
      str
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

    const formatLicenseShortHe = (status: string, subsidized: boolean): string => {
      if (status === 'stop_order_active') return 'צו הפסקה מנהלי פעיל';
      if (subsidized || status === 'symbol_recognized') return 'מעון סמל מוכר ומסובסד';
      if (status === 'active_license') return 'רישיון הפעלה בתוקף';
      if (status === 'in_licensing_process') return 'בתהליך רישוי';
      return 'מופיע במרשם רשמי';
    };

    const renderIndexHtmlWithOpenGraph = async (
      rawUrl: string
    ): Promise<string | null> => {
      if (!cachedIndexHtml) return null;

      let title =
        'ילדי היקר — שקיפות מחירים ופיקוח במעונות וגני ילדים | הסדנא לידע ציבורי';
      let description =
        'השוואת מחירים שקופה ומנורמלת ומיפוי סטטוס רישוי ופיקוח של מעונות וגני ילדים בגילאי לידה עד 6 בישראל — מבוסס על מאגרי הממשלה ודיווחי הורים מאומתים.';

      try {
        const parsedUrl = new URL(rawUrl, 'https://dear-child.hasadna.org.il');
        const daycareId = (parsedUrl.searchParams.get('daycare') || '').trim();
        const savedParam = (parsedUrl.searchParams.get('saved') || '').trim();

        if (
          daycareId &&
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
            daycareId
          )
        ) {
          const detail = await repository.getDaycareDetails(
            daycareId,
            config.activeSchoolYear
          );
          if (detail) {
            const dc = detail.daycare;
            const repPrice =
              detail.benchmarks.target_price_nis ??
              detail.price_matrix_by_age[0]?.representative_price_nis ??
              null;
            const priceText =
              repPrice !== null
                ? `₪${repPrice.toLocaleString('en-US')} לחודש`
                : 'טרם דווח מחיר';
            const licenseText = formatLicenseShortHe(
              dc.license_status,
              dc.is_subsidized_symbol
            );
            title = `${dc.display_name} (${dc.city_name_he}) — ילדי היקר`;
            description = `${dc.full_address_public} · ${licenseText} · ${priceText}`;
          }
        } else if (savedParam) {
          const ids = savedParam
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
          if (ids.length > 0) {
            title = `רשימת ${ids.length} מסגרות שמורות להשוואה — ילדי היקר`;
            description = `צפייה והשוואה של ${ids.length} מעונות וגני ילדים שנבחרו על המפה וברשימה.`;
          }
        }
      } catch {
        // Keep baseline OpenGraph metadata on malformed query
      }

      const safeTitle = escapeHtmlAttr(title);
      const safeDesc = escapeHtmlAttr(description);
      const ogTags = [
        `<meta property="og:type" content="website" />`,
        `<meta property="og:site_name" content="ילדי היקר — הסדנא לידע ציבורי" />`,
        `<meta property="og:locale" content="he_IL" />`,
        `<meta property="og:title" content="${safeTitle}" />`,
        `<meta property="og:description" content="${safeDesc}" />`,
        `<meta name="twitter:card" content="summary" />`,
        `<meta name="twitter:title" content="${safeTitle}" />`,
        `<meta name="twitter:description" content="${safeDesc}" />`,
      ].join('\n    ');

      return cachedIndexHtml
        .replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`)
        .replace(/<\/head>/i, `    ${ogTags}\n  </head>`);
    };

    await app.register(fastifyStatic, {
      root: staticDir,
      prefix: '/',
      index: false,
      setHeaders: (res, filePath) => {
        if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (filePath.endsWith('index.html')) {
          res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
        }
      },
    });

    app.get('/', async (request, reply) => {
      const html = await renderIndexHtmlWithOpenGraph(request.url);
      if (html) {
        reply
          .header('Cache-Control', 'public, max-age=0, must-revalidate')
          .type('text/html; charset=utf-8')
          .send(html);
        return;
      }
      return reply.sendFile('index.html');
    });

    app.setNotFoundHandler(async (request, reply) => {
      if (
        request.url.startsWith('/api/') ||
        request.url.startsWith('/mcp')
      ) {
        reply.status(404).send({
          error: 'NOT_FOUND',
          message_he: 'נקודת הקצה המבוקשת לא נמצאה.',
        });
        return;
      }
      const html = await renderIndexHtmlWithOpenGraph(request.url);
      if (html) {
        reply
          .header('Cache-Control', 'public, max-age=0, must-revalidate')
          .type('text/html; charset=utf-8')
          .send(html);
        return;
      }
      return reply.sendFile('index.html');
    });
  }

  if (config.nodeEnv !== 'test') {
    app.addHook('onReady', () => {
      // חימום מטמון סיכות המפה ברקע עם עליית השרת כדי שגם המבקר הראשון יקבל תשובה מיידית
      void mapPinsCache
        .getOrBuild(`map_pins_compact:${config.activeSchoolYear}`, async () => {
          const result = await repository.searchDaycares({
            school_year: config.activeSchoolYear,
            page: 1,
            page_size: 50,
            sort_by: 'name',
            format: 'map_pins',
          });
          return {
            meta: buildMetaEnvelope({
              total_count: result.totalCount,
              city_median_price_nis: result.cityMedianPriceNis,
              format: 'map_pins_compact',
            }),
            compact: encodeCompactMapPins(result.mapPins || []),
          };
        })
        .catch(() => {
          // כשלון חימום ראשוני לא מפריע לעליית השרת
        });
    });
  }

  if (managedPools.length > 0) {
    app.addHook('onClose', async () => {
      await Promise.all(managedPools.map((p) => p.end()));
    });
  }

  return app;
}

if (
  process.argv[1] &&
  (process.argv[1].endsWith('server.js') ||
    process.argv[1].endsWith('server.ts'))
) {
  const config = loadConfig();
  buildServer(config)
    .then((app) => app.listen({ port: config.port, host: config.host }))
    .catch((err) => {
      console.error('Failed to start Dear Child server:', err);
      process.exit(1);
    });
}
