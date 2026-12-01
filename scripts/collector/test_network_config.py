import unittest
from network_config import remove_dead_local_proxies


class NetworkTests(unittest.TestCase):
    def test_only_dead_local_proxies_are_removed_without_changing_other_settings(self):
        env = {'HTTP_PROXY': 'http://127.0.0.1:7897', 'https_proxy': 'http://localhost:7897', 'ALL_PROXY': 'http://remote.example:3128', 'NO_PROXY': 'localhost', 'OTHER': 'keep'}
        removed = remove_dead_local_proxies(env, lambda host, port: False)
        self.assertEqual(removed, ['HTTP_PROXY', 'https_proxy'])
        self.assertEqual(env['ALL_PROXY'], 'http://remote.example:3128')
        self.assertEqual(env['NO_PROXY'], 'localhost')
        self.assertEqual(env['OTHER'], 'keep')

    def test_working_local_proxy_is_preserved(self):
        env = {'HTTP_PROXY': 'http://127.0.0.1:7897'}
        self.assertEqual(remove_dead_local_proxies(env, lambda host, port: True), [])


if __name__ == '__main__':
    unittest.main()
