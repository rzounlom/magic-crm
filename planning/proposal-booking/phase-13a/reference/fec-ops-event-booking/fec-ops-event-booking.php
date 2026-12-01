<?php
/**
 * Plugin Name: FEC OPS - Customer Event Recommendations & Booking
 * Description: Isolated test preview of the customer recommendation and booking experience. No live transactions.
 * Version: 1.0.0
 * Requires PHP: 7.4
 * Author: FEC OPS
 */
if (!defined('ABSPATH')) exit;
function fecops_erb_frame() {
    $url = plugins_url('assets/preview.html', __FILE__);
    return '<iframe title="FEC OPS event booking demo" src="' . esc_url($url) . '" sandbox="allow-scripts allow-modals" style="width:100%;height:85vh;min-height:600px;border:0;background:#fafafa" loading="lazy"></iframe>';
}
add_shortcode('fec_ops_event_booking', function() {
    if (!current_user_can('manage_options')) return '<p>Event booking preview is restricted to administrators.</p>';
    return fecops_erb_frame();
});
add_action('admin_menu', function() {
    add_menu_page('Event Booking Preview', 'Event Booking Preview', 'manage_options', 'fecops-event-booking-preview', function() {
        if (!current_user_can('manage_options')) return;
        echo '<div class="wrap"><h1>Customer Event Recommendations &amp; Booking</h1><p>Test mode only. No live emails, payments or reservations. Shortcode: <code>[fec_ops_event_booking]</code> (administrators only).</p>';
        echo fecops_erb_frame();
        echo '</div>';
    }, 'dashicons-tickets-alt');
});
