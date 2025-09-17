document.addEventListener('DOMContentLoaded', function() {
    const stateSelect = document.querySelector('select[name="state"]');

    // Add some debug logging
    console.log('Starting state fetch');

    // Make the API request
    fetch('/api/states/', {
        method: 'GET',
        headers: {
            'Accept': 'application/json',
            'X-Requested-With': 'XMLHttpRequest'
        }
    })
        .then(response => {
            console.log('Response status:', response.status);
            if (!response.ok) {
                throw new Error('Network response was not ok');
            }
            return response.json();
        })
        .then(data => {
            console.log('Received data:', data);

            // Clear existing options
            stateSelect.innerHTML = '<option value="">Select State</option>';

            // Add the states
            data.states.forEach(state => {
                const option = document.createElement('option');
                option.value = state.code;
                option.textContent = state.name;
                stateSelect.appendChild(option);
            });
        })
        .catch(error => {
            console.error('Error:', error);
            stateSelect.innerHTML = '<option value="">Error loading states</option>';
        });
});