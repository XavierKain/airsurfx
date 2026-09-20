<?php
/**
 * AirsurfX — synchro du carnet de cordes.
 *
 * Pas de comptes : un appareil génère une clé secrète, les autres la reçoivent
 * par QR code. Le carnet est rangé sous le SHA-256 de la clé, donc la clé
 * elle-même ne touche jamais le disque : qui lit le serveur ne peut pas
 * rejouer une clé pour lire un carnet.
 *
 * Contrepartie assumée : clé perdue = carnet perdu, et qui a la clé a le
 * carnet. C'est le bon compromis pour un carnet de spots, pas pour des
 * données sensibles.
 *
 * Deux routes :
 *   GET  api.php?op=pull&key=…            → {rev, doc}
 *   POST api.php?op=push  {key, doc, rev} → {rev}  ou 409 {rev, doc} si le
 *                                            serveur a bougé (le client fusionne
 *                                            et rejoue)
 */

declare(strict_types=1);

const DATA_DIR   = __DIR__ . '/../../.airsurfx-data';
const MAX_BYTES  = 512 * 1024;     // un carnet raisonnable pèse quelques Ko
const MAX_DOCS   = 5000;           // garde-fou disque
const MIN_WRITE_INTERVAL = 1.0;    // secondes entre deux écritures d'un même carnet
const KEY_RE     = '/^[0-9A-HJ-NP-TV-Z]{26}$/';   // base32 Crockford, sans I L O U

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

// Même origine en production. En développement, l'app tourne sur localhost.
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
if (preg_match('#^https?://(localhost|127\.0\.0\.1)(:\d+)?$#', $origin)) {
    header('Access-Control-Allow-Origin: ' . $origin);
    header('Access-Control-Allow-Headers: Content-Type');
    header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
}
if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') { http_response_code(204); exit; }

function fail(int $code, string $msg, array $extra = []): never {
    http_response_code($code);
    echo json_encode(['error' => $msg] + $extra, JSON_UNESCAPED_UNICODE);
    exit;
}

function pathFor(string $key): string {
    $h = hash('sha256', $key);
    // deux niveaux : évite des dizaines de milliers d'entrées dans un seul dossier
    $dir = DATA_DIR . '/' . substr($h, 0, 2) . '/' . substr($h, 2, 2);
    if (!is_dir($dir) && !@mkdir($dir, 0700, true) && !is_dir($dir))
        fail(500, 'stockage indisponible');
    return $dir . '/' . substr($h, 4) . '.json';
}

function readDoc(string $file): array {
    if (!is_file($file)) return ['rev' => 0, 'doc' => null];
    $raw = @file_get_contents($file);
    if ($raw === false) fail(500, 'lecture impossible');
    $j = json_decode($raw, true);
    if (!is_array($j)) return ['rev' => 0, 'doc' => null];
    return ['rev' => (int)($j['rev'] ?? 0), 'doc' => $j['doc'] ?? null,
            'at' => (int)($j['at'] ?? 0)];
}

function countDocs(): int {
    $n = 0;
    foreach (glob(DATA_DIR . '/*/*/*.json') ?: [] as $_) $n++;
    return $n;
}

$op  = $_GET['op'] ?? '';
$key = $_GET['key'] ?? '';
$body = null;

if ($op === 'push') {
    $raw = file_get_contents('php://input');
    if ($raw === false || strlen($raw) > MAX_BYTES)
        fail(413, 'carnet trop volumineux (max ' . (MAX_BYTES / 1024) . ' Ko)');
    $body = json_decode($raw, true);
    if (!is_array($body)) fail(400, 'JSON invalide');
    $key = (string)($body['key'] ?? '');
}

if (!preg_match(KEY_RE, $key)) fail(400, 'clé de synchro invalide');

if (!is_dir(DATA_DIR) && !@mkdir(DATA_DIR, 0700, true) && !is_dir(DATA_DIR))
    fail(500, 'stockage indisponible');
if (!is_file(DATA_DIR . '/.htaccess'))
    @file_put_contents(DATA_DIR . '/.htaccess', "Require all denied\n");

$file = pathFor($key);

if ($op === 'pull') {
    $cur = readDoc($file);
    echo json_encode(['rev' => $cur['rev'], 'doc' => $cur['doc']], JSON_UNESCAPED_UNICODE);
    exit;
}

if ($op !== 'push') fail(404, 'route inconnue');

$doc = $body['doc'] ?? null;
if (!is_array($doc) || !isset($doc['ropes']) || !is_array($doc['ropes']))
    fail(400, 'carnet invalide');
if (count($doc['ropes']) > 2000) fail(413, 'trop de cordes');

$fp = @fopen($file, 'c+');
if ($fp === false) fail(500, 'écriture impossible');
if (!flock($fp, LOCK_EX)) { fclose($fp); fail(503, 'carnet occupé, réessayez'); }

$size = (int)(fstat($fp)['size'] ?? 0);
$cur  = ['rev' => 0, 'doc' => null, 'at' => 0];
if ($size > 0) {
    $raw = stream_get_contents($fp, $size, 0);
    $j = json_decode((string)$raw, true);
    if (is_array($j)) $cur = ['rev' => (int)($j['rev'] ?? 0), 'doc' => $j['doc'] ?? null,
                              'at' => (float)($j['at'] ?? 0)];
} elseif (countDocs() >= MAX_DOCS) {
    flock($fp, LOCK_UN); fclose($fp); @unlink($file);
    fail(507, 'stockage saturé');
}

$base = (int)($body['rev'] ?? 0);
if ($base !== $cur['rev']) {
    flock($fp, LOCK_UN); fclose($fp);
    fail(409, 'le carnet a changé côté serveur', ['rev' => $cur['rev'], 'doc' => $cur['doc']]);
}
if ($cur['at'] > 0 && microtime(true) - $cur['at'] < MIN_WRITE_INTERVAL) {
    flock($fp, LOCK_UN); fclose($fp);
    fail(429, 'trop d\'écritures, réessayez dans une seconde');
}

$next = ['rev' => $cur['rev'] + 1, 'at' => microtime(true), 'doc' => $doc];
$out  = json_encode($next, JSON_UNESCAPED_UNICODE);
if ($out === false) { flock($fp, LOCK_UN); fclose($fp); fail(400, 'carnet non encodable'); }

ftruncate($fp, 0); rewind($fp); fwrite($fp, $out); fflush($fp);
flock($fp, LOCK_UN); fclose($fp);
@chmod($file, 0600);

echo json_encode(['rev' => $next['rev']], JSON_UNESCAPED_UNICODE);
