import 'package:flutter/material.dart';
import 'package:flutter_lucide/flutter_lucide.dart';
import '../../services/backend_service.dart';
import '../../theme/app_theme.dart';

class EventsScreen extends StatefulWidget {
  final BackendService? backend;
  const EventsScreen({super.key, this.backend});

  @override
  State<EventsScreen> createState() => _EventsScreenState();
}

class _EventsScreenState extends State<EventsScreen> {
  late final BackendService _backend;
  bool _loading = true;
  String? _error;
  List<Map<String, dynamic>> _events = const [];

  @override
  void initState() {
    super.initState();
    _backend = widget.backend ?? BackendService();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await _backend.invokeFunction('app-social', 'listAllEvents', const {});
      if (!mounted) return;
      setState(() {
        _events = res is List ? res.whereType<Map<String, dynamic>>().toList() : const [];
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _error = 'Unable to load events.';
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Events', style: TextStyle(fontWeight: FontWeight.w800)),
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
              : _events.isEmpty
                  ? RefreshIndicator(
                      onRefresh: _load,
                      child: ListView(
                        children: const [
                          SizedBox(height: 120),
                          Icon(LucideIcons.calendar, size: 40, color: Colors.grey),
                          SizedBox(height: 12),
                          Center(child: Text('No upcoming events right now.')),
                        ],
                      ),
                    )
                  : RefreshIndicator(
                      onRefresh: _load,
                      child: ListView.separated(
                        padding: const EdgeInsets.all(14),
                        itemCount: _events.length,
                        separatorBuilder: (_, __) => const Divider(height: 1),
                        itemBuilder: (_, i) {
                          final ev = _events[i];
                          return ListTile(
                            leading: const Icon(LucideIcons.calendar, color: AppTheme.primaryBrand),
                            title: Text((ev['title'] ?? 'Event').toString(), style: const TextStyle(fontWeight: FontWeight.w700)),
                            subtitle: Text('${ev['date'] ?? ''} · ${ev['location'] ?? ''}'),
                          );
                        },
                      ),
                    ),
    );
  }
}

class MyTicketsScreen extends StatelessWidget {
  const MyTicketsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('My Event Tickets', style: TextStyle(fontWeight: FontWeight.w800))),
      body: const Center(
        child: Padding(
          padding: EdgeInsets.all(24),
          child: Text('No event tickets yet. Register for an event to see your tickets here.', textAlign: TextAlign.center),
        ),
      ),
    );
  }
}
