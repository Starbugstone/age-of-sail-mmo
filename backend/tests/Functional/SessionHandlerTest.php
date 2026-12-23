<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Http\SessionHandler;
use Symfony\Bundle\FrameworkBundle\Test\KernelTestCase;

/** Session rows are written when the session changes, never by a poll that only reads it. */
final class SessionHandlerTest extends KernelTestCase
{
    public function testAnUnchangedSessionIsNotWrittenAndAnEndedOneStaysEnded(): void
    {
        /** @var \Doctrine\DBAL\Connection $db */
        $db = static::getContainer()->get('doctrine.dbal.default_connection');
        $pdo = $db->getNativeConnection();
        self::assertInstanceOf(\PDO::class, $pdo);
        $handler = new SessionHandler($pdo, ['db_table' => 'sessions', 'lock_mode' => 0]);
        $id = 'lean-session-test';
        $row = static fn (): array|false => $db->fetchAssociative('SELECT sess_data, sess_time, sess_lifetime FROM sessions WHERE sess_id = ?', [$id]);

        self::assertTrue($handler->open('', 'AOSSESSID'));
        self::assertSame('', $handler->read($id));
        self::assertTrue($handler->write($id, 'token|s:1:"a";'));
        $db->executeStatement('UPDATE sessions SET sess_time = sess_time - 60, sess_lifetime = sess_lifetime - 60 WHERE sess_id = ?', [$id]);
        $stored = $row();
        self::assertIsArray($stored);
        self::assertSame('token|s:1:"a";', $handler->read($id));
        self::assertTrue($handler->updateTimestamp($id, 'token|s:1:"a";'));
        self::assertEquals($stored, $row(), 'An unchanged session writes nothing.');
        self::assertTrue($handler->write($id, 'token|s:1:"b";'));
        $changed = $row();
        self::assertIsArray($changed);
        self::assertGreaterThan($stored['sess_lifetime'], $changed['sess_lifetime'], 'A change moves the expiry.');

        self::assertTrue($handler->destroy($id));
        self::assertTrue($handler->updateTimestamp($id, 'token|s:1:"b";'));
        self::assertFalse($row(), 'A poll that ends after a sign-out does not bring the session back.');
    }
}
