import 'package:flutter/material.dart';
import 'package:flutter_lucide/flutter_lucide.dart';
import '../../services/lalao_repository.dart';
import '../../services/bachs_payment_service.dart';
import '../../theme/app_theme.dart';

class WalletScreen extends StatefulWidget {
  final int initialTab;
  final LalaoRepository? repository;

  const WalletScreen({super.key, this.initialTab = 0, this.repository});

  @override
  State<WalletScreen> createState() => _WalletScreenState();
}

class _WalletScreenState extends State<WalletScreen> {
  late final LalaoRepository _repo;
  bool _loading = true;
  String? _error;
  LiveWallet? _wallet;
  List<Map<String, dynamic>> _transactions = const [];

  @override
  void initState() {
    super.initState();
    _repo = widget.repository ?? LalaoRepository();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final results = await Future.wait([
        _repo.fetchWallet(),
        _repo.fetchTransactions(),
      ]);
      if (!mounted) return;
      setState(() {
        _wallet = results[0] as LiveWallet?;
        _transactions = results[1] as List<Map<String, dynamic>>;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _error = 'Unable to load wallet. Please sign in and retry.';
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Wallet', style: TextStyle(fontWeight: FontWeight.w800)),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? Center(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(_error!),
                      const SizedBox(height: 8),
                      ElevatedButton(onPressed: _load, child: const Text('Retry')),
                    ],
                  ),
                )
              : RefreshIndicator(
                  onRefresh: _load,
                  child: ListView(
                    padding: const EdgeInsets.all(16),
                    children: [
                      Container(
                        padding: const EdgeInsets.all(20),
                        decoration: BoxDecoration(
                          gradient: const LinearGradient(
                            colors: [AppTheme.primaryBrand, AppTheme.secondaryBrand],
                          ),
                          borderRadius: BorderRadius.circular(20),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Text('Lalao Wallet Balance', style: TextStyle(color: Colors.white70, fontSize: 12)),
                            const SizedBox(height: 6),
                            Text(
                              _wallet != null
                                  ? '${_wallet!.balanceCredits.toStringAsFixed(0)} LC'
                                  : 'Sign in required',
                              style: const TextStyle(
                                color: Colors.white,
                                fontSize: 26,
                                fontWeight: FontWeight.w900,
                              ),
                            ),
                            const SizedBox(height: 12),
                            ElevatedButton.icon(
                              onPressed: () async {
                                final ctrl = TextEditingController();
                                final amount = await showDialog<int>(
                                  context: context,
                                  builder: (ctx) => AlertDialog(
                                    title: const Text('Fund Wallet (BACHS)'),
                                    content: TextField(
                                      controller: ctrl,
                                      keyboardType: TextInputType.number,
                                      decoration: const InputDecoration(
                                        hintText: 'Amount in NGN (₦100 – ₦500,000)',
                                      ),
                                    ),
                                    actions: [
                                      TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
                                      ElevatedButton(
                                        onPressed: () => Navigator.pop(ctx, int.tryParse(ctrl.text.trim())),
                                        child: const Text('Continue'),
                                      ),
                                    ],
                                  ),
                                );
                                if (amount == null || !mounted) return;
                                final err = BachsPaymentService.validateAmountNgn(amount);
                                if (err != null) {
                                  ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(err)));
                                  return;
                                }
                                final init = await BachsPaymentService().initializeFunding(amount);
                                if (!mounted) return;
                                ScaffoldMessenger.of(context).showSnackBar(
                                  SnackBar(
                                    content: Text(
                                      init != null
                                          ? 'Funding initialized (Ref: ${init.reference})'
                                          : 'Could not initialize BACHS funding. Please sign in.',
                                    ),
                                  ),
                                );
                              },
                              icon: const Icon(LucideIcons.plus_circle, size: 16),
                              label: const Text('Fund Wallet'),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 20),
                      const Text(
                        'Transaction History',
                        style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15),
                      ),
                      const SizedBox(height: 10),
                      if (_transactions.isEmpty)
                        const Padding(
                          padding: EdgeInsets.symmetric(vertical: 32),
                          child: Center(
                            child: Text('No transactions yet.', style: TextStyle(color: Colors.grey)),
                          ),
                        )
                      else
                        ..._transactions.map((tx) {
                          final desc = (tx['description'] ?? tx['type'] ?? 'Transaction').toString();
                          final status = (tx['status'] ?? 'completed').toString();
                          final amount = tx['amount'] ?? 0;
                          return ListTile(
                            contentPadding: EdgeInsets.zero,
                            leading: const Icon(LucideIcons.wallet, color: AppTheme.primaryBrand),
                            title: Text(desc, style: const TextStyle(fontWeight: FontWeight.w600)),
                            subtitle: Text(status),
                            trailing: Text(
                              '$amount LC',
                              style: const TextStyle(fontWeight: FontWeight.w800),
                            ),
                          );
                        }),
                    ],
                  ),
                ),
    );
  }
}
