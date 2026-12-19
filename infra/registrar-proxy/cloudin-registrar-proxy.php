<?php
/**
 * Cloudin — reenviador de IP fija para las APIs de los registradores (DonDominio y dinahosting).
 *
 * Vercel no tiene IP de salida fija y DonDominio solo acepta llamadas desde IPs autorizadas (corta la
 * conexión TLS a las demás). Este archivo va en un servidor con IP fija (el mismo del reenviador de
 * WHMCS, 54.37.17.20), recibe la petición del panel y la reenvía tal cual al registrador.
 * Mismo protocolo que el de WHMCS (server/providers/registrar/form-transport.ts):
 *   POST, cuerpo de formulario, URL real en `X-Target-Url`, token en `X-Ola-Token` y en `ola_proxy_token`.
 *
 * Reglas:
 *  1. Solo POST y solo con el token (comparación en tiempo constante).
 *  2. Solo reenvía a los destinos de ALLOWED (https, host exacto y ruta `/<módulo>/<acción>/`): sin SSRF abierto.
 *  3. Nunca registra ni guarda el cuerpo (lleva usuario y contraseña de la API).
 *  4. Sin reintentos ni redirecciones, 20 s, solo IPv4 (el registrador ve la IP autorizada).
 *  5. Devuelve el estado y el cuerpo del registrador sin tocarlos.
 *
 * Instalar: copiar a un vhost con HTTPS del servidor de IP fija y poner en PROXY_TOKEN (abajo) el mismo
 * valor que REGISTRAR_PROXY_TOKEN de Vercel (32+ caracteres), como el reenviador de WHMCS; o dejarlo como
 * está y definir REGISTRAR_PROXY_TOKEN como variable de entorno del vhost. El token nunca va al repositorio:
 * la copia con el token puesto se guarda como *.local.php (ignorado por git).
 * Después, en DonDominio: Mi cuenta › API › IPs autorizadas → 54.37.17.20.
 */
declare(strict_types=1);

const PROXY_TOKEN = 'REPLACE_WITH_REGISTRAR_PROXY_TOKEN';

const ALLOWED = [
    'simple-api.dondominio.net' => '#^/[a-z]+/[a-z]+/$#',
    'dinahosting.com' => '#^/special/api\.php$#',
];
const TIMEOUT_SECONDS = 20;
const MAX_BODY_BYTES = 200000;

function refuse(int $status, string $message): void
{
    http_response_code($status);
    header('Content-Type: application/json');
    echo json_encode(['success' => false, 'message' => 'proxy: ' . $message]);
    exit;
}

function header_value(string $name): string
{
    $key = 'HTTP_' . strtoupper(str_replace('-', '_', $name));
    if (isset($_SERVER[$key]) && $_SERVER[$key] !== '') {
        return (string) $_SERVER[$key];
    }
    if (function_exists('getallheaders')) {
        foreach (getallheaders() as $header => $value) {
            if (strcasecmp((string) $header, $name) === 0) {
                return (string) $value;
            }
        }
    }
    return '';
}

$started = microtime(true);
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    refuse(405, 'method not allowed');
}
$expected = PROXY_TOKEN !== 'REPLACE_WITH_REGISTRAR_PROXY_TOKEN'
    ? PROXY_TOKEN
    : (string) (getenv('REGISTRAR_PROXY_TOKEN') ?: '');
if (strlen($expected) < 32) {
    refuse(500, 'not configured');
}

$target = header_value('X-Target-Url');
$parts = parse_url($target);
$host = is_array($parts) ? strtolower((string) ($parts['host'] ?? '')) : '';
$path = is_array($parts) ? (string) ($parts['path'] ?? '') : '';
if (
    !is_array($parts) || ($parts['scheme'] ?? '') !== 'https' || isset($parts['port']) || isset($parts['user'])
    || isset($parts['query']) || isset($parts['fragment']) || !isset(ALLOWED[$host]) || preg_match(ALLOWED[$host], $path) !== 1
) {
    refuse(400, 'target not allowed');
}

$body = file_get_contents('php://input', false, null, 0, MAX_BODY_BYTES + 1);
if ($body === false || strlen($body) > MAX_BODY_BYTES) {
    refuse(413, 'body too large');
}
$bodyToken = '';
if (preg_match('/(?:^|&)ola_proxy_token=([^&]*)/', $body, $match) === 1) {
    $bodyToken = urldecode($match[1]);
    $body = ltrim((string) preg_replace('/(?:^|&)ola_proxy_token=[^&]*/', '', $body), '&');
}
$received = header_value('X-Ola-Token');
if ($received === '') {
    $received = $bodyToken;
}
if ($received === '') {
    refuse(401, 'unauthorized (no token received)');
}
if (!hash_equals($expected, trim($received))) {
    refuse(401, 'unauthorized (token mismatch)');
}

$curl = curl_init('https://' . $host . $path);
curl_setopt_array($curl, [
    CURLOPT_POST => true,
    CURLOPT_POSTFIELDS => $body,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_FOLLOWLOCATION => false,
    CURLOPT_TIMEOUT => TIMEOUT_SECONDS,
    CURLOPT_CONNECTTIMEOUT => 5,
    CURLOPT_IPRESOLVE => CURL_IPRESOLVE_V4,
    CURLOPT_SSL_VERIFYPEER => true,
    CURLOPT_SSL_VERIFYHOST => 2,
    CURLOPT_HTTPHEADER => [
        'Content-Type: application/x-www-form-urlencoded; charset=utf-8',
        'Accept: application/json',
    ],
]);
$response = curl_exec($curl);
$status = (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
$contentType = (string) curl_getinfo($curl, CURLINFO_CONTENT_TYPE);

// Solo destino, estado y duración: nunca el cuerpo ni las cabeceras.
error_log(sprintf('cloudin-registrar-proxy host=%s path=%s status=%d ms=%d', $host, $path, $response === false ? 502 : $status, (int) ((microtime(true) - $started) * 1000)));

if ($response === false) {
    refuse(502, 'upstream unreachable');
}
http_response_code($status);
if ($contentType !== '') {
    header('Content-Type: ' . $contentType);
}
echo $response;
