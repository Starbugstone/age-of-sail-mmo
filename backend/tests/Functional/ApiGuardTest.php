<?php

declare(strict_types=1);

namespace App\Tests\Functional;

final class ApiGuardTest extends WebCase
{
    public function testFormEncodedPostIsRejected(): void
    {
        $this->client->request('POST', '/api/v1/auth/register', ['email' => 'x@example.test']);
        self::assertResponseStatusCodeSame(415);
        self::assertSame('json_required', $this->errorCode());
    }

    public function testCrossOriginPostIsRejected(): void
    {
        $this->postJson('/api/v1/auth/password-reset', ['email' => 'x@example.test'], ['HTTP_ORIGIN' => 'https://evil.example']);
        self::assertResponseStatusCodeSame(403);
        self::assertSame('cross_origin', $this->errorCode());

        $this->postJson('/api/v1/auth/password-reset', ['email' => 'x@example.test'], ['HTTP_SEC_FETCH_SITE' => 'cross-site']);
        self::assertResponseStatusCodeSame(403);
    }

    public function testNullOriginIsNotThisOrigin(): void
    {
        $this->postJson('/api/v1/auth/password-reset', ['email' => 'x@example.test'], ['HTTP_ORIGIN' => 'null']);
        self::assertResponseStatusCodeSame(403);
        self::assertSame('cross_origin', $this->errorCode());
        $this->postJson('/api/v1/auth/password-reset', ['email' => 'x@example.test'], ['HTTP_SEC_FETCH_SITE' => 'same-site']);
        self::assertResponseStatusCodeSame(403);
    }

    public function testBodiesAbove8KiBAreRefused(): void
    {
        $this->postJson('/api/v1/auth/password-reset', ['email' => 'x@example.test', 'pad' => str_repeat('a', 9 * 1024)]);
        self::assertResponseStatusCodeSame(413);
        self::assertSame('payload_too_large', $this->errorCode());
        $this->client->request('POST', '/api/v1/auth/password-reset', server: ['CONTENT_TYPE' => 'application/json', 'HTTP_CONTENT_LENGTH' => '100000'], content: '{}');
        self::assertResponseStatusCodeSame(413);
    }

    public function testSameOriginPostIsAccepted(): void
    {
        $this->postJson('/api/v1/auth/password-reset', ['email' => 'x@example.test'], ['HTTP_ORIGIN' => 'http://localhost', 'HTTP_SEC_FETCH_SITE' => 'same-origin']);
        self::assertResponseStatusCodeSame(202);
    }

    public function testHealthFollowsTheDeploymentContract(): void
    {
        $this->client->request('GET', '/api/health');
        self::assertResponseIsSuccessful();
        self::assertSame(['status' => 'ok'], $this->json());
        self::assertFalse($this->client->getResponse()->headers->has('X-Release-Id'));

        $file = static::getContainer()->getParameter('kernel.project_dir').'/public/release.txt';
        $id = str_repeat('a', 40).'-20261213000000-0123abcd';
        file_put_contents($file, $id."\n");
        try {
            $this->client->request('GET', '/api/health');
            self::assertResponseHeaderSame('X-Release-Id', $id);
        } finally {
            unlink($file);
        }
    }
}
