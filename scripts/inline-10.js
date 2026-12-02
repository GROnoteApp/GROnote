
document.addEventListener('click', function(event) {
    const dropdown = document.getElementById('plant-setup-dropdown');
    if (dropdown && dropdown.open && !dropdown.contains(event.target)) {
        dropdown.open = false;
    }
});
